package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type managedUserKey struct{}
type managedOwnerKey struct{}
type aiTabClaims struct {
	V int `json:"v"`
	Kind string `json:"kind"`
	Sub string `json:"sub"`
	Owner string `json:"owner"`
	Role string `json:"role"`
	Session string `json:"session"`
	Context string `json:"context"`
	Aud string `json:"aud"`
	Exp int64 `json:"exp"`
}

func (s *aiTabServer) signClaims(c aiTabClaims) string {
	b, _ := json.Marshal(c)
	p := base64.RawURLEncoding.EncodeToString(b)
	m := hmac.New(sha256.New, []byte(s.secret))
	m.Write([]byte(p))
	return p + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *aiTabServer) verifyClaims(value, kind, token string) (aiTabClaims, bool) {
	var c aiTabClaims
	parts := strings.Split(value, ".")
	if len(parts) != 2 || len(value) > 8192 { return c, false }
	sig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil { return c, false }
	m := hmac.New(sha256.New, []byte(s.secret))
	m.Write([]byte(parts[0]))
	if !hmac.Equal(sig, m.Sum(nil)) { return c, false }
	b, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(b, &c) != nil { return c, false }
	session := sha256.Sum256([]byte(token))
	contextHash := sha256.Sum256([]byte(token + "\n" + c.Role + "\n" + c.Owner))
	if c.V != 1 || c.Kind != kind || c.Aud != s.uiOrigin || c.Exp <= time.Now().Unix() ||
		!aiTabUUID.MatchString(c.Sub) || !aiTabUUID.MatchString(c.Owner) ||
		(c.Role != "user" && c.Role != "admin") || (c.Role == "user" && c.Sub != c.Owner) ||
		c.Session != hex.EncodeToString(session[:]) || c.Context != hex.EncodeToString(contextHash[:16]) {
		return c, false
	}
	return c, true
}

func aiTabContext(r *http.Request, origin string) string {
	if v := r.Header.Get("X-AiTab-App"); v != "" { return v }
	ref, err := url.Parse(r.Referer())
	if err != nil || ref.Scheme + "://" + ref.Host != origin { return "" }
	return ref.Query().Get("aitab_app")
}

func managedSetting(ns, key string) bool {
	switch ns {
	case "system":
		switch key { case "upload.maxFileSize", "upload.duplicateCheck.enabled", "upload.duplicateCheck.mode", "webglImageViewerDebug", "queueConcurrency": return false }
	case "privacy":
		return key != "upload.autoEraseLocation"
	case "map":
		switch key { case "provider", "mapbox.token", "mapbox.style", "maplibre.token", "maplibre.style", "amap.key", "amap.securityCode", "tencent.key", "tianditu.key", "tianditu.securityKey": return false }
	case "location":
		switch key { case "language", "provider", "mapbox.token", "amap.key", "tencent.key", "tencent.secretKey", "tianditu.key", "tianditu.securityKey", "nominatim.baseUrl": return false }
	}
	return true
}

func managedBootstrapSetting(ns, key string) bool {
	return !managedSetting(ns, key) && ns != "location" && key != "queueConcurrency"
}

func managedAllowed(r *http.Request, admin bool) bool {
	p := strings.TrimSuffix(r.URL.Path, "/")
	if p == "/api/profile" { return r.Method == http.MethodGet }
	if p == "/api/system/settings/all" { return r.Method == http.MethodGet }
	if p == "/api/system/tours" { return true }
	if strings.HasPrefix(p, "/api/system/settings") {
		if !admin { return false }
		rest := strings.TrimPrefix(p, "/api/system/settings")
		if rest == "/schema" || rest == "/fields" || rest == "/batch" { return true }
		parts := strings.Split(strings.Trim(rest, "/"), "/")
		if len(parts) == 1 { return parts[0] == "system" || parts[0] == "privacy" || parts[0] == "map" || parts[0] == "location" }
		return len(parts) >= 2 && !managedSetting(parts[0], strings.Join(parts[1:], "."))
	}
	if p == "/api/system/stats" || p == "/api/system/logs" || strings.HasPrefix(p, "/api/queue/") ||
		p == "/api/photos/exif/reindex" || p == "/api/photos/livephoto/manage" { return admin }
	if p == "/api/photos" || strings.HasPrefix(p, "/api/photos/") || p == "/api/albums" || strings.HasPrefix(p, "/api/albums/") { return true }
	return strings.HasPrefix(p, "/image/") || strings.HasPrefix(p, "/thumb/") || strings.HasPrefix(p, "/storage/")
}
func (a *App) managedProcess(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/photos/process")
	if path == "" && r.Method == http.MethodPost {
		var body struct {
			Payload struct {
				Type string `json:"type"`
				StorageKey string `json:"storageKey"`
				AlbumID *int64 `json:"albumId,omitempty"`
			} `json:"payload"`
		}
		decoder := json.NewDecoder(io.LimitReader(r.Body, 16384))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&body) != nil || decoder.Decode(&struct{}{}) != io.EOF ||
			(body.Payload.Type != "photo" && body.Payload.Type != "live-photo-video") || body.Payload.StorageKey == "" {
			errorJSON(w, http.StatusBadRequest, "Invalid upload task"); return
		}
		if body.Payload.AlbumID != nil {
			var exists int
			if *body.Payload.AlbumID <= 0 || a.db.QueryRowContext(r.Context(), `SELECT 1 FROM albums WHERE id=?`, *body.Payload.AlbumID).Scan(&exists) != nil {
				errorJSON(w, http.StatusBadRequest, "Album not found"); return
			}
		}
		if _, err := a.storage.Meta(r.Context(), body.Payload.StorageKey); err != nil {
			errorJSON(w, http.StatusBadRequest, "Uploaded object not found"); return
		}
		payload, err := json.Marshal(body.Payload)
		if err != nil { errorJSON(w, 400, "Invalid upload task"); return }
		result, err := a.db.ExecContext(r.Context(), `INSERT INTO pipeline_queue(payload,priority,max_attempts,status) VALUES(?,1,3,'pending')`, string(payload))
		if err != nil { errorJSON(w, 500, "Unable to queue upload"); return }
		id, err := result.LastInsertId()
		if err != nil { errorJSON(w, 500, "Unable to queue upload"); return }
		a.wakeQueue()
		writeJSON(w, 201, map[string]any{"success":true, "taskId":id, "payload":body.Payload, "message":"Task added to queue successfully"})
		return
	}
	if strings.HasPrefix(path, "/") && r.Method == http.MethodGet {
		id, err := strconv.ParseInt(strings.TrimPrefix(path, "/"), 10, 64)
		if err != nil || id <= 0 { errorJSON(w, 400, "Invalid task ID"); return }
		var status, message string
		err = a.db.QueryRowContext(r.Context(), `SELECT status,COALESCE(error_message,'') FROM pipeline_queue WHERE id=? AND json_extract(payload,'$.type') IN ('photo','live-photo-video')`, id).Scan(&status, &message)
		if err != nil { errorJSON(w, 404, "Task not found"); return }
		writeJSON(w, 200, map[string]any{"taskId":id, "status":status, "error":message, "errorMessage":message})
		return
	}
	errorJSON(w, 404, "Not Found")
}

type aiTabIdentity struct {
	ID string `json:"id"`
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Email string `json:"email"`
	Administrator bool `json:"administrator"`
}
type aiTabServer struct {
	cfg Config
	mainOrigin, uiOrigin, workerOrigin, secret string
	client *http.Client
	mu sync.Mutex
	apps map[string]*App
}

var aiTabUUID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var aiTabContextID = regexp.MustCompile(`^[0-9a-f]{32}$`)

func validOrigin(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" && u.User == nil && u.Path == "" && u.RawQuery == "" && u.Fragment == ""
}

func runAiTab(cfg Config) error {
	s := &aiTabServer{cfg: cfg, mainOrigin: os.Getenv("AITAB_MAIN_ORIGIN"), uiOrigin: os.Getenv("AITAB_UI_ORIGIN"), workerOrigin: os.Getenv("AITAB_WORKERS_ORIGIN"), secret: os.Getenv("AITAB_SHARED_SECRET"), apps: make(map[string]*App), client: &http.Client{Timeout: 2*time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	if !validOrigin(s.mainOrigin) || !validOrigin(s.uiOrigin) || !validOrigin(s.workerOrigin) || len(s.secret) < 32 {
		return errors.New("invalid AiTab origins or shared secret")
	}
	defer s.close()
	server := &http.Server{Addr: cfg.Addr, Handler: s, ReadHeaderTimeout: 5*time.Second, IdleTimeout: 120*time.Second, MaxHeaderBytes: 1<<20}
	// Reuse the original signal-aware shutdown; this host App owns only its log.
	host := &App{logs: NewLogBuffer(filepath.Join(cfg.DataDir, "logs", "server.log"))}
	return host.serve(server)
}

func (s *aiTabServer) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, app := range s.apps {
		app.stopWorkers()
		_ = app.db.Close()
	}
}

func (s *aiTabServer) tenant(id string) (*App, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if app := s.apps[id]; app != nil { return app, nil }
	cfg := s.cfg
	cfg.DataDir = filepath.Join(s.cfg.DataDir, "tenants", id)
	cfg.DBPath = filepath.Join(cfg.DataDir, "app.sqlite3")
	cfg.LocalPath = filepath.Join(cfg.DataDir, "storage")
	if err := os.MkdirAll(cfg.DataDir, 0700); err != nil { return nil, err }
	db, err := openDatabase(cfg.DBPath)
	if err != nil { return nil, err }
	db.SetMaxOpenConns(cfg.DBMaxOpenConns)
	db.SetMaxIdleConns(cfg.DBMaxOpenConns)
	app := &App{cfg: cfg, db: db, managed: true, queueWake: make(chan struct{}, 1), stop: make(chan struct{}), logs: NewLogBuffer(filepath.Join(cfg.DataDir, "logs", "app.log")), mediaSlots: make(chan struct{}, cfg.MediaConcurrency)}
	fail := func(err error) (*App, error) { _ = db.Close(); return nil, err }
	if err = app.ensureSchema(); err != nil { return fail(err) }
	if err = app.ensureDefaultSettings(); err != nil { return fail(err) }
	// This row is local to the tenant database and never authenticates a request.
	if _, err = db.Exec(`INSERT INTO users(id,name,email,created_at,is_admin) VALUES(1,'aitab-owner','owner@aitab.invalid',unixepoch(),1) ON CONFLICT(id) DO NOTHING`); err != nil { return fail(err) }
	if err = app.normalizeFirstLaunch(); err != nil { return fail(err) }
	if _, err = app.publicSettingsSnapshot(context.Background()); err != nil { return fail(err) }
	app.storage = &aiTabStorage{server:s, owner:id}
	app.startWorkers()
	s.apps[id] = app
	return app, nil
}

func (s *aiTabServer) internal(ctx context.Context, path string, body any) (*http.Response, error) {
	payload, err := json.Marshal(body)
	if err != nil { return nil, err }
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.workerOrigin+path, bytes.NewReader(payload))
	if err != nil { return nil, err }
	req.Header.Set("Authorization", "Bearer "+s.secret)
	req.Header.Set("Content-Type", "application/json")
	return s.client.Do(req)
}

func (s *aiTabServer) session(ctx context.Context, token string) (aiTabIdentity, int) {
	var result struct { User aiTabIdentity `json:"user"` }
	resp, err := s.internal(ctx, "/dtab/internal/album/session", map[string]string{"token": token})
	if err != nil { return result.User, http.StatusServiceUnavailable }
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized { return result.User, http.StatusUnauthorized }
	if resp.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&result) != nil { return result.User, http.StatusServiceUnavailable }
	if !aiTabUUID.MatchString(result.User.ID) { return aiTabIdentity{}, http.StatusServiceUnavailable }
	return result.User, http.StatusOK
}

func (s *aiTabServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "same-origin")
	w.Header().Set("Content-Security-Policy", "frame-ancestors "+s.mainOrigin)
	if r.URL.Path == "/api/health" && r.Method == http.MethodGet {
		w.Header().Set("Cache-Control", "no-store")
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, s.workerOrigin+"/dtab/internal/album/health", nil)
		if err != nil { errorJSON(w, http.StatusServiceUnavailable, "Account service unavailable"); return }
		req.Header.Set("Authorization", "Bearer "+s.secret)
		resp, err := s.client.Do(req)
		if err != nil { errorJSON(w, http.StatusServiceUnavailable, "Account service unavailable"); return }
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK { errorJSON(w, http.StatusServiceUnavailable, "Account service unavailable"); return }
		writeJSON(w, http.StatusOK, map[string]string{"status":"ok"}); return
	}
	if (r.Method == http.MethodGet || r.Method == http.MethodHead) && strings.HasPrefix(r.URL.Path, "/_nuxt/") {
		http.FileServer(http.Dir(s.cfg.WebDir)).ServeHTTP(w, r); return
	}
	w.Header().Set("Cache-Control", "no-store")
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get("Origin") != s.uiOrigin {
		errorJSON(w, http.StatusForbidden, "Invalid origin"); return
	}
	token, err := r.Cookie("ddli_web_token")
	if err != nil || token.Value == "" { errorJSON(w, http.StatusUnauthorized, "Unauthorized"); return }
	launch := r.URL.Path == "/aitab/launch"
	document := launch || (!strings.HasPrefix(r.URL.Path, "/api/") && !strings.HasPrefix(r.URL.Path, "/image/") && !strings.HasPrefix(r.URL.Path, "/thumb/") && !strings.HasPrefix(r.URL.Path, "/storage/"))
	if document && (r.Method != http.MethodGet || r.Header.Get("Sec-Fetch-Dest") != "iframe") {
		errorJSON(w, http.StatusForbidden, "Iframe required"); return
	}
	var claims aiTabClaims
	var valid bool
	if launch {
		claims, valid = s.verifyClaims(r.URL.Query().Get("ticket"), "launch", token.Value)
	} else {
		contextID := aiTabContext(r, s.uiOrigin)
		if document { contextID = r.URL.Query().Get("aitab_app") }
		if aiTabContextID.MatchString(contextID) {
			cookie, e := r.Cookie("aitab_album_"+contextID)
			if e == nil { claims, valid = s.verifyClaims(cookie.Value, "app", token.Value); valid = valid && claims.Context == contextID }
		}
	}
	if !valid { errorJSON(w, http.StatusUnauthorized, "Invalid grant"); return }
	identity, status := s.session(r.Context(), token.Value)
	if status != http.StatusOK { errorJSON(w, status, http.StatusText(status)); return }
	if identity.ID != claims.Sub || (claims.Role == "admin" && !identity.Administrator) {
		errorJSON(w, http.StatusForbidden, "Invalid role or session"); return
	}
	if launch {
		claims.Kind = "app"; claims.Exp = time.Now().Add(12*time.Hour).Unix()
		http.SetCookie(w, &http.Cookie{Name:"aitab_album_"+claims.Context, Value:s.signClaims(claims), Path:"/", HttpOnly:true, SameSite:http.SameSiteLaxMode, Secure:strings.HasPrefix(s.uiOrigin, "https://"), MaxAge:12*60*60})
		path := "/dashboard/photos"
		if claims.Role == "admin" { path = "/dashboard/queue" }
		http.Redirect(w, r, path+"?aitab_app="+claims.Context, http.StatusFound); return
	}
	admin := claims.Role == "admin"
	if document {
		path := strings.TrimSuffix(r.URL.Path, "/")
		allowed := path == "/dashboard/photos" || path == "/dashboard/albums" || (admin && (path == "/dashboard/queue" || path == "/dashboard/logs" || path == "/dashboard/settings/privacy" || path == "/dashboard/settings/map" || path == "/dashboard/settings/system"))
		if !allowed { errorJSON(w, http.StatusForbidden, "Forbidden"); return }
	} else if !managedAllowed(r, admin) {
		errorJSON(w, http.StatusForbidden, "Forbidden"); return
	}
	app, err := s.tenant(claims.Owner)
	if err != nil { errorJSON(w, http.StatusServiceUnavailable, "Library unavailable"); return }
	isAdmin := 0
	if admin { isAdmin = 1 }
	user := map[string]any{"id":int64(1), "username":identity.Username, "nickname":identity.Nickname, "email":identity.Email, "avatar":"", "isAdmin":isAdmin, "canManageAlbum":admin, "canEditLibrary":true}
	ctx := context.WithValue(r.Context(), managedUserKey{}, user)
	ctx = context.WithValue(ctx, managedOwnerKey{}, true)
	if r.URL.Path == "/api/photos/process" || strings.HasPrefix(r.URL.Path, "/api/photos/process/") {
		app.managedProcess(&privateResponseWriter{ResponseWriter:w}, r.WithContext(ctx))
		return
	}
	app.ServeHTTP(&privateResponseWriter{ResponseWriter:w}, r.WithContext(ctx))
}

// Tenant responses must never be reused after a different AiTab user signs in.
type privateResponseWriter struct { http.ResponseWriter }
func (w *privateResponseWriter) WriteHeader(status int) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.ResponseWriter.WriteHeader(status)
}
func (w *privateResponseWriter) Write(p []byte) (int, error) {
	w.Header().Set("Cache-Control", "private, no-store")
	return w.ResponseWriter.Write(p)
}
func (w *privateResponseWriter) Flush() {
	w.Header().Set("Cache-Control", "private, no-store")
	if f, ok := w.ResponseWriter.(http.Flusher); ok { f.Flush() }
}


type aiTabStorage struct { server *aiTabServer; owner string }
func (s *aiTabStorage) Prefix() string { return "" }
func (s *aiTabStorage) PublicURL(key string) string { return (&url.URL{Path:"/image/" + strings.TrimLeft(key, "/")}).EscapedPath() }
func (s *aiTabStorage) SignedURL(_ context.Context, key, _ string) (string, error) { return "/api/photos/upload?key="+url.QueryEscape(key), nil }
func (s *aiTabStorage) request(ctx context.Context, method, key string, body io.Reader, size int64, contentType string) (*http.Response, error) {
	query := url.Values{"owner":{s.owner}, "key":{key}}
	req, err := http.NewRequestWithContext(ctx, method, s.server.workerOrigin+"/dtab/internal/album/object?"+query.Encode(), body)
	if err != nil { return nil, err }
	req.Header.Set("Authorization", "Bearer "+s.server.secret)
	if contentType != "" { req.Header.Set("Content-Type", contentType) }
	if body != nil && size >= 0 { req.ContentLength = size }
	resp, err := s.server.client.Do(req)
	if err != nil { return nil, err }
	if resp.StatusCode == http.StatusNotFound { resp.Body.Close(); return nil, ErrStorageNotFound }
	if resp.StatusCode < 200 || resp.StatusCode >= 300 { resp.Body.Close(); return nil, fmt.Errorf("private storage %s failed: HTTP %d", method, resp.StatusCode) }
	return resp, nil
}
func (s *aiTabStorage) Create(ctx context.Context, key string, data []byte, ct string) (Object, error) { return s.CreateReader(ctx, key, bytes.NewReader(data), int64(len(data)), ct) }
func (s *aiTabStorage) CreateReader(ctx context.Context, key string, reader io.Reader, size int64, ct string) (Object, error) {
	resp, err := s.request(ctx, http.MethodPut, key, reader, size, ct)
	if err != nil { return Object{}, err }; defer resp.Body.Close()
	var result struct { Key string `json:"key"`; Size int64 `json:"size"`; LastModified string `json:"lastModified"` }
	if err = json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&result); err != nil { return Object{}, err }
	if result.Key != key || result.Size < 0 || (size >= 0 && result.Size != size) { return Object{}, errors.New("invalid private storage response") }
	return Object{Key:key, Size:result.Size, ModTime:parseTime(result.LastModified)}, nil
}
func (s *aiTabStorage) Open(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	resp, err := s.request(ctx, http.MethodGet, key, nil, -1, "")
	if err != nil { return nil, Object{}, err }
	return resp.Body, Object{Key:key, Size:resp.ContentLength, ModTime:parseHTTPTime(resp.Header.Get("Last-Modified"))}, nil
}
func parseHTTPTime(value string) time.Time { t, _ := http.ParseTime(value); return t }
func (s *aiTabStorage) Get(ctx context.Context, key string) ([]byte, error) { r, _, err := s.Open(ctx, key); if err != nil { return nil, err }; defer r.Close(); return io.ReadAll(r) }
func (s *aiTabStorage) Delete(ctx context.Context, key string) error { resp, err := s.request(ctx, http.MethodDelete, key, nil, -1, ""); if err != nil { return err }; return resp.Body.Close() }
func (s *aiTabStorage) Meta(ctx context.Context, key string) (Object, error) {
	resp, err := s.request(ctx, http.MethodHead, key, nil, -1, "")
	if err != nil { return Object{}, err }; defer resp.Body.Close()
	size, err := strconv.ParseInt(resp.Header.Get("Content-Length"), 10, 64)
	if err != nil { return Object{}, err }
	return Object{Key:key, Size:size, ModTime:parseHTTPTime(resp.Header.Get("Last-Modified"))}, nil
}

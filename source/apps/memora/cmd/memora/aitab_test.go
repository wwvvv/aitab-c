package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type aiTabRoundTrip func(*http.Request) (*http.Response, error)
func (f aiTabRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func aiTabResponse(status int, body string) *http.Response {
	return &http.Response{StatusCode:status, Header:make(http.Header), Body:io.NopCloser(strings.NewReader(body)), ContentLength:int64(len(body))}
}

func aiTabTestClaims(token, owner, role string) aiTabClaims {
	sub := "01234567-89ab-cdef-0123-456789abcdef"
	session := sha256.Sum256([]byte(token))
	context := sha256.Sum256([]byte(token+"\n"+role+"\n"+owner))
	return aiTabClaims{V:1, Kind:"launch", Sub:sub, Owner:owner, Role:role, Session:hex.EncodeToString(session[:]), Context:hex.EncodeToString(context[:16]), Aud:"http://127.0.0.1:18188", Exp:time.Now().Add(time.Minute).Unix()}
}

func aiTabTestRequest(s *aiTabServer, c aiTabClaims, method, path, body string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.AddCookie(&http.Cookie{Name:"ddli_web_token", Value:"token"})
	c.Kind = "app"
	r.AddCookie(&http.Cookie{Name:"aitab_album_"+c.Context, Value:s.signClaims(c)})
	r.Header.Set("X-AiTab-App", c.Context)
	r.Header.Set("Origin", s.uiOrigin)
	return r
}

func TestAiTabLaunchValidationAndSession(t *testing.T) {
	status := http.StatusOK
	admin := false
	s := &aiTabServer{uiOrigin:"http://127.0.0.1:18188", mainOrigin:"http://127.0.0.1:18187", workerOrigin:"http://worker", secret:strings.Repeat("s",32), client:&http.Client{Transport:aiTabRoundTrip(func(r *http.Request) (*http.Response,error) {
		if status == 0 { return nil, errors.New("unavailable") }
		b, _ := json.Marshal(map[string]any{"user":map[string]any{"id":"01234567-89ab-cdef-0123-456789abcdef", "administrator":admin}})
		return aiTabResponse(status, string(b)), nil
	})}}
	c := aiTabTestClaims("token","01234567-89ab-cdef-0123-456789abcdef","user")
	launch := func(c aiTabClaims, token, dest string, tamper bool) *httptest.ResponseRecorder {
		ticket := s.signClaims(c)
		if tamper { ticket += "x" }
		r := httptest.NewRequest(http.MethodGet, "/aitab/launch?ticket="+ticket, nil)
		r.AddCookie(&http.Cookie{Name:"ddli_web_token",Value:token})
		r.Header.Set("Sec-Fetch-Dest",dest)
		w := httptest.NewRecorder(); s.ServeHTTP(w,r); return w
	}
	if w := launch(c,"token","iframe",false); w.Code != http.StatusFound || len(w.Result().Cookies()) != 1 || !w.Result().Cookies()[0].HttpOnly { t.Fatalf("launch: %d",w.Code) }
	if w := launch(c,"token","document",false); w.Code != http.StatusForbidden { t.Fatal(w.Code) }
	if w := launch(c,"token","iframe",true); w.Code != http.StatusUnauthorized { t.Fatal(w.Code) }
	if w := launch(c,"other","iframe",false); w.Code != http.StatusUnauthorized { t.Fatal(w.Code) }
	expired := c; expired.Exp = time.Now().Add(-time.Second).Unix()
	if w := launch(expired,"token","iframe",false); w.Code != http.StatusUnauthorized { t.Fatal(w.Code) }
	other := aiTabTestClaims("token","11234567-89ab-cdef-0123-456789abcdef","admin")
	if w := launch(other,"token","iframe",false); w.Code != http.StatusForbidden { t.Fatal(w.Code) }
	status = http.StatusUnauthorized
	if w := launch(c,"token","iframe",false); w.Code != http.StatusUnauthorized { t.Fatal(w.Code) }
	status = 0
	if w := launch(c,"token","iframe",false); w.Code != http.StatusServiceUnavailable { t.Fatal(w.Code) }
}

func TestAiTabContextsAndPermissions(t *testing.T) {
	owner := "01234567-89ab-cdef-0123-456789abcdef"
	other := "11234567-89ab-cdef-0123-456789abcdef"
	s := &aiTabServer{cfg:Config{DataDir:t.TempDir(), DBMaxOpenConns:2, MediaConcurrency:1, WorkerCount:1}, apps:make(map[string]*App), uiOrigin:"http://127.0.0.1:18188", mainOrigin:"http://127.0.0.1:18187", workerOrigin:"http://worker", secret:strings.Repeat("s",32), client:&http.Client{Transport:aiTabRoundTrip(func(r *http.Request) (*http.Response,error) {
		if r.Method == http.MethodHead {
			if r.URL.Query().Get("owner") != owner { return aiTabResponse(404,""),nil }
			resp := aiTabResponse(200,""); resp.Header.Set("Content-Length","10"); return resp,nil
		}
		return aiTabResponse(200, `{"user":{"id":"01234567-89ab-cdef-0123-456789abcdef","username":"test","administrator":true}}`), nil
	})}}
	defer s.close()
	user := aiTabTestClaims("token",owner,"user")
	admin := aiTabTestClaims("token",other,"admin")
	target, err := s.tenant(other); if err != nil { t.Fatal(err) }
	if _, err := target.db.Exec(`INSERT INTO photos(id,title) VALUES('other-private','Other')`); err != nil { t.Fatal(err) }
	call := func(c aiTabClaims, method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder(); s.ServeHTTP(w,aiTabTestRequest(s,c,method,path,body)); return w
	}
	if w := call(user,"GET","/api/profile",""); w.Code != 200 || !strings.Contains(w.Body.String(), `"isAdmin":0`) || !strings.Contains(w.Body.String(), `"canManageAlbum":false`) { t.Fatalf("profile: %d %s",w.Code,w.Body.String()) }
	if w := call(admin,"GET","/api/profile",""); w.Code != 200 || !strings.Contains(w.Body.String(), `"isAdmin":1`) { t.Fatalf("admin profile: %d %s",w.Code,w.Body.String()) }
	if w := call(user,"GET","/api/photos",""); w.Code != 200 || strings.Contains(w.Body.String(),"other-private") { t.Fatalf("user library: %d %s",w.Code,w.Body.String()) }
	if w := call(admin,"GET","/api/photos",""); w.Code != 200 || !strings.Contains(w.Body.String(),"other-private") { t.Fatalf("target library: %d %s",w.Code,w.Body.String()) }
	for _, p := range []string{"/api/queue/task/list","/api/system/logs","/api/system/stats","/api/system/settings/fields","/api/logout"} {
		if w := call(user,"GET",p,""); w.Code != 403 { t.Fatalf("%s: %d",p,w.Code) }
	}
	body := `{"updates":[{"namespace":"system","key":"queueConcurrency","value":2}]}`
	if w := call(user,"PUT","/api/system/settings/batch",body); w.Code != 403 { t.Fatal(w.Code) }
	body = `{"updates":[{"namespace":"analytics","key":"headScripts","value":"bad"}]}`
	if w := call(admin,"PUT","/api/system/settings/batch",body); w.Code != 403 { t.Fatal(w.Code) }
	if w := call(user,"GET","/api/albums",""); w.Code != 200 { t.Fatalf("owned albums: %d",w.Code) }
	if w := call(user,"POST","/api/albums",`{"title":"Owned"}`); w.Code != 200 || !strings.Contains(w.Body.String(), `"title":"Owned"`) { t.Fatalf("album create: %d %s",w.Code,w.Body.String()) }
	if w := call(admin,"GET","/api/albums",""); w.Code != 200 || strings.Contains(w.Body.String(), `"title":"Owned"`) { t.Fatalf("album crossed tenants: %d %s",w.Code,w.Body.String()) }
	if w := call(admin,"GET","/api/system/settings/fields?namespace=system",""); w.Code != 200 || strings.Contains(w.Body.String(),"auth.github") || !strings.Contains(w.Body.String(),"queueConcurrency") { t.Fatalf("settings fields: %d %s",w.Code,w.Body.String()) }
	if w := call(user,"GET","/api/system/settings/all",""); w.Code != 200 || strings.Contains(w.Body.String(),"headScripts") || strings.Contains(w.Body.String(),"auth.github") { t.Fatalf("bootstrap: %d %s",w.Code,w.Body.String()) }
	for _, payload := range []string{
		`{"payload":{"type":"photo-metadata-update","storageKey":"a.jpg"}}`,
		`{"payload":{"type":"photo","storageKey":"a.jpg"},"priority":9}`,
		`{"payload":{"type":"photo","storageKey":"a.jpg","eraseLocation":true}}`,
		`{"payload":{"type":"photo","storageKey":"a.jpg","albumId":999999}}`,
	} {
		if w := call(user,"POST","/api/photos/process",payload); w.Code != 400 { t.Fatalf("process %s: %d",payload,w.Code) }
	}
	created := call(user,"POST","/api/photos/process",`{"payload":{"type":"photo","storageKey":"a.jpg"}}`)
	if created.Code != 201 { t.Fatalf("process upload: %d %s",created.Code,created.Body.String()) }
	var task struct { TaskID int64 `json:"taskId"` }
	if json.Unmarshal(created.Body.Bytes(), &task) != nil || task.TaskID <= 0 { t.Fatalf("missing task id: %s",created.Body.String()) }
	if w := call(user,"GET",fmt.Sprintf("/api/photos/process/%d",task.TaskID),""); w.Code != 200 || !strings.Contains(w.Body.String(), `"status"`) { t.Fatalf("upload progress: %d %s",w.Code,w.Body.String()) }
	if w := call(admin,"GET",fmt.Sprintf("/api/photos/process/%d",task.TaskID),""); w.Code != 404 { t.Fatalf("cross-tenant progress: %d",w.Code) }
	r := aiTabTestRequest(s,user,"GET","/api/photos",""); r.Header.Set("X-AiTab-App",admin.Context)
	w := httptest.NewRecorder(); s.ServeHTTP(w,r); if w.Code != 401 { t.Fatal(w.Code) }
	r = httptest.NewRequest("GET","/dashboard/photos?aitab_app="+user.Context,nil); r.AddCookie(&http.Cookie{Name:"ddli_web_token",Value:"token"})
	w = httptest.NewRecorder(); s.ServeHTTP(w,r); if w.Code != 403 { t.Fatal(w.Code) }
	r = httptest.NewRequest("GET","/api/photos",nil); r.AddCookie(&http.Cookie{Name:"ddli_web_token",Value:"token"})
	w = httptest.NewRecorder(); s.ServeHTTP(w,r); if w.Code != 401 { t.Fatal(w.Code) }
}

func TestAiTabRejectsCrossOriginMutationBeforeSession(t *testing.T) {
	s := &aiTabServer{uiOrigin:"http://127.0.0.1:18188"}
	r := httptest.NewRequest(http.MethodPost,"/api/photos",nil)
	r.Header.Set("Origin","http://evil.example")
	w := httptest.NewRecorder(); s.ServeHTTP(w,r)
	if w.Code != http.StatusForbidden { t.Fatalf("cross-origin mutation returned %d",w.Code) }
}

func TestAiTabStorageStreamsAndPreservesFailures(t *testing.T) {
	owner := "01234567-89ab-cdef-0123-456789abcdef"
	calls := 0
	s := &aiTabServer{workerOrigin:"http://worker", secret:strings.Repeat("s",32), client:&http.Client{Transport:aiTabRoundTrip(func(r *http.Request) (*http.Response,error) {
		calls++
		if r.URL.Query().Get("owner") != owner || r.URL.Query().Get("key") != "photo/a.jpg" || r.Header.Get("Authorization") != "Bearer "+strings.Repeat("s",32) { t.Fatal("incorrect private bridge request") }
		if r.Method == http.MethodPut {
			body, err := io.ReadAll(r.Body); if err != nil || string(body) != "payload" { t.Fatalf("upload body %q: %v",body,err) }
			return aiTabResponse(201, `{"key":"photo/a.jpg","size":7,"lastModified":"2026-01-01T00:00:00Z"}`),nil
		}
		if calls == 2 { return aiTabResponse(503,"unavailable"),nil }
		return aiTabResponse(404,"missing"),nil
	})}}
	storage := &aiTabStorage{server:s,owner:owner}
	if _, err := storage.CreateReader(context.Background(),"photo/a.jpg",strings.NewReader("payload"),7,"image/jpeg"); err != nil { t.Fatal(err) }
	if _, _, err := storage.Open(context.Background(),"photo/a.jpg"); err == nil || errors.Is(err,ErrStorageNotFound) { t.Fatalf("outage treated as missing: %v",err) }
	if _, _, err := storage.Open(context.Background(),"photo/a.jpg"); !errors.Is(err,ErrStorageNotFound) { t.Fatalf("missing object error = %v",err) }
}

func TestAiTabTenantDatabasesAreIndependent(t *testing.T) {
	s := &aiTabServer{cfg:Config{DataDir:t.TempDir(), DBMaxOpenConns:2, MediaConcurrency:1, WorkerCount:1}, apps:make(map[string]*App)}
	defer s.close()
	a, err := s.tenant("01234567-89ab-cdef-0123-456789abcdef")
	if err != nil { t.Fatal(err) }
	b, err := s.tenant("11234567-89ab-cdef-0123-456789abcdef")
	if err != nil { t.Fatal(err) }
	if _, err := a.db.Exec(`INSERT INTO photos(id,title) VALUES('private','Private')`); err != nil { t.Fatal(err) }
	var count int
	if err := b.db.QueryRow(`SELECT COUNT(*) FROM photos WHERE id='private'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("other library contains %d private photos: %v", count, err)
	}
	if again, err := s.tenant("01234567-89ab-cdef-0123-456789abcdef"); err != nil || again != a {
		t.Fatalf("tenant cache did not reuse its app: %v", err)
	}
}

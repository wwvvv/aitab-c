package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (a *App) serveStorage(w http.ResponseWriter, r *http.Request) {
	if _, ok := a.storage.(*LocalStorage); !ok {
		errorJSON(w, 404, "Not Found")
		return
	}
	s := a.storage.(*LocalStorage)
	key := strings.TrimPrefix(r.URL.Path, "/storage/")
	if !a.mediaAccess(r, key) {
		errorJSON(w, 404, "Photo not found")
		return
	}
	p, err := s.path(key)
	if err != nil || !safePath(s.base, p) {
		errorJSON(w, 400, "Invalid path")
		return
	}
	f, err := os.Open(p)
	if err != nil {
		errorJSON(w, 404, "Not Found")
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		errorJSON(w, 404, "Not Found")
		return
	}
	w.Header().Set("Cache-Control", mediaCacheControl)
	w.Header().Set("Accept-Ranges", "bytes")
	// The stored object is user content. ServeContent is given no modification
	// time, so it cannot answer a conditional request out of a browser or
	// shared cache: every request reads the object and sends it again.
	http.ServeContent(w, r, st.Name(), time.Time{}, f)
}
func safePath(base, p string) bool {
	base, _ = filepath.Abs(base)
	p, _ = filepath.Abs(p)
	return p == base || strings.HasPrefix(p, base+string(os.PathSeparator))
}
func (a *App) serveImage(w http.ResponseWriter, r *http.Request) {
	key := strings.TrimPrefix(r.URL.Path, "/image/")
	if !a.mediaAccess(r, key) {
		errorJSON(w, http.StatusNotFound, "Photo not found")
		return
	}
	mediaCtx, cancel := a.mediaContext(r.Context())
	defer cancel()
	if streamStorage, ok := a.storage.(ReaderStorage); ok {
		reader, object, resolvedKey, err := a.openMedia(streamStorage, mediaCtx, key)
		if err != nil {
			if errors.Is(err, ErrStorageNotFound) {
				a.removeMissingPhotoReference(key)
			}
			if a.managed && !errors.Is(err, ErrStorageNotFound) {
				errorJSON(w, http.StatusBadGateway, "Storage unavailable")
			} else {
				errorJSON(w, http.StatusNotFound, "Photo not found")
			}
			return
		}
		defer reader.Close()
		w.Header().Set("Cache-Control", mediaCacheControl)
		if contentType := mime.TypeByExtension(strings.ToLower(filepath.Ext(resolvedKey))); contentType != "" {
			w.Header().Set("Content-Type", contentType)
		}
		if seeker, ok := reader.(io.ReadSeeker); ok {
			// No modification time: a conditional request must not be answered
			// with a 304 out of a cache.
			http.ServeContent(w, r, filepath.Base(resolvedKey), time.Time{}, seeker)
			return
		}
		if r.Header.Get("Range") != "" {
			data, err := readLimited(reader, a.mediaLimit())
			if err != nil {
				errorJSON(w, http.StatusBadGateway, "Unable to read photo")
				return
			}
			http.ServeContent(w, r, filepath.Base(resolvedKey), object.ModTime, bytes.NewReader(data))
			return
		}
		if object.Size >= 0 {
			w.Header().Set("Content-Length", fmt.Sprint(object.Size))
		}
		_, _ = io.Copy(w, reader)
		return
	}
	data, err := a.readStorageBytes(mediaCtx, key)
	if err != nil {
		if errors.Is(err, ErrStorageNotFound) {
			a.removeMissingPhotoReference(key)
		}
		errorJSON(w, 404, "Photo not found")
		return
	}
	w.Header().Set("Cache-Control", mediaCacheControl)
	http.ServeContent(w, r, filepath.Base(key), time.Time{}, bytes.NewReader(data))
}

// openMedia reads the exact key stored in the database. Generated Live Photo
// videos use MP4 consistently, so silently probing alternate extensions would
// turn missing-media requests into unnecessary remote calls.
func (a *App) openMedia(storage ReaderStorage, ctx context.Context, key string) (io.ReadCloser, Object, string, error) {
	reader, object, err := storage.Open(ctx, key)
	if err != nil {
		return nil, Object{}, "", err
	}
	return reader, object, key, nil
}
func (a *App) serveThumb(w http.ResponseWriter, r *http.Request) {
	target := strings.TrimPrefix(r.URL.Path, "/thumb/")
	target, _ = urlPathUnescape(target)
	// The thumbnail route is handed a URL, a /storage or /image path, or a bare
	// key depending on the provider, and all of them name the object the same
	// way once the route prefix is off.
	accessKey := target
	if strings.HasPrefix(target, "/storage/") || strings.HasPrefix(target, "/image/") {
		accessKey = strings.TrimPrefix(strings.TrimPrefix(target, "/storage/"), "/image/")
	}
	if !a.mediaAccess(r, accessKey) {
		errorJSON(w, http.StatusNotFound, "Photo not found")
		return
	}
	if strings.HasPrefix(target, "/storage/") || strings.HasPrefix(target, "/image/") {
		key := strings.TrimPrefix(strings.TrimPrefix(target, "/storage/"), "/image/")
		data, err := a.readStorageBytes(r.Context(), key)
		if err != nil {
			if errors.Is(err, ErrStorageNotFound) {
				a.removeMissingPhotoReference(key)
			}
			errorJSON(w, 404, "Photo not found")
			return
		}
		a.writeThumbnail(w, r, data, mime.TypeByExtension(strings.ToLower(filepath.Ext(key))))
		return
	}
	if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
		if a.managed {
			errorJSON(w, http.StatusForbidden, "Remote thumbnail URLs are unavailable")
			return
		}
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target, nil)
		if err != nil {
			errorJSON(w, 404, "Photo not found")
			return
		}
		mediaCtx, cancel := a.mediaContext(r.Context())
		defer cancel()
		req = req.WithContext(mediaCtx)
		resp, err := storageHTTPClient.Do(req)
		if err != nil {
			errorJSON(w, 404, "Photo not found")
			return
		}
		defer resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			errorJSON(w, http.StatusNotFound, "Photo not found")
			return
		}
		data, err := readLimited(resp.Body, a.mediaLimit())
		if err != nil {
			errorJSON(w, http.StatusBadGateway, "Unable to read photo")
			return
		}
		a.writeThumbnail(w, r, data, resp.Header.Get("Content-Type"))
		return
	}
	data, err := a.readStorageBytes(r.Context(), target)
	if err != nil {
		if errors.Is(err, ErrStorageNotFound) {
			a.removeMissingPhotoReference(target)
		}
		errorJSON(w, 404, "Photo not found")
		return
	}
	a.writeThumbnail(w, r, data, mime.TypeByExtension(strings.ToLower(filepath.Ext(target))))
}

// writeThumbnail mirrors the Nuxt Sharp route: every source is normalized to
// an auto-oriented JPEG, while retaining a readable source as a fallback when
// FFmpeg cannot decode a legacy format.
func (a *App) writeThumbnail(w http.ResponseWriter, r *http.Request, data []byte, sourceType string) {
	mediaCtx, cancel := a.mediaContext(r.Context())
	defer cancel()
	thumbnail, err := ffmpegJPEGContext(mediaCtx, a.cfg.FFmpeg, data)
	if err == nil && len(thumbnail) > 0 {
		data = thumbnail
		sourceType = "image/jpeg"
	}
	if sourceType == "" {
		sourceType = http.DetectContentType(data)
	}
	w.Header().Set("Content-Type", sourceType)
	w.Header().Set("Cache-Control", mediaCacheControl)
	_, _ = w.Write(data)
}
func urlPathUnescape(v string) (string, error) { return url.PathUnescape(v) }

// removeMissingPhotoReference keeps the gallery database in sync when a
// remote provider confirms that an object was deleted outside Memora.
func (a *App) removeMissingPhotoReference(key string) {
	key = strings.TrimLeft(strings.ReplaceAll(key, "\\", "/"), "/")
	if key == "" || a.db == nil {
		return
	}
	candidates := []string{key}
	if prefix := strings.Trim(a.storage.Prefix(), "/"); prefix != "" && !strings.HasPrefix(key, prefix+"/") {
		candidates = append(candidates, prefix+"/"+key)
	}
	placeholders := strings.Repeat("?,", len(candidates)-1) + "?"
	args := make([]any, len(candidates))
	for i, candidate := range candidates {
		args[i] = candidate
	}
	rows, err := a.db.Query(`SELECT id,storage_key,thumbnail_key,live_photo_video_key FROM photos WHERE storage_key IN (`+placeholders+`) OR thumbnail_key IN (`+placeholders+`) OR live_photo_video_key IN (`+placeholders+`)`, append(append(append([]any{}, args...), args...), args...)...)
	if err != nil {
		return
	}
	type staleReference struct{ id, original, thumbnail, liveVideo string }
	stale := []staleReference{}
	for rows.Next() {
		var id, original, thumbnail, liveVideo string
		if rows.Scan(&id, &original, &thumbnail, &liveVideo) != nil {
			continue
		}
		stale = append(stale, staleReference{id: id, original: original, thumbnail: thumbnail, liveVideo: liveVideo})
	}
	_ = rows.Close()
	for _, record := range stale {
		id, original, thumbnail, liveVideo := record.id, record.original, record.thumbnail, record.liveVideo
		matches := func(value string) bool {
			value = strings.TrimLeft(strings.ReplaceAll(value, "\\", "/"), "/")
			for _, candidate := range candidates {
				if value == candidate {
					return true
				}
			}
			return false
		}
		switch {
		case matches(original):
			if _, err := a.db.Exec(`DELETE FROM photos WHERE id=?`, id); err == nil {
				a.logs.Add("storage", "removed stale photo reference "+id)
			}
		case matches(thumbnail):
			_, _ = a.db.Exec(`UPDATE photos SET thumbnail_key=NULL,thumbnail_url=NULL WHERE id=?`, id)
		case matches(liveVideo):
			_, _ = a.db.Exec(`UPDATE photos SET is_live_photo=0,live_photo_video_key=NULL,live_photo_video_url=NULL WHERE id=?`, id)
		}
	}
}

func (a *App) serveWeb(w http.ResponseWriter, r *http.Request) {
	webDir := a.cfg.WebDir
	// Older deployments may still copy the generated bundle to ./web. When
	// the default output directory is absent, preserve that layout without
	// requiring a configuration change.
	if _, err := os.Stat(filepath.Join(webDir, "index.html")); err != nil && a.cfg.WebDir == defaultWebDir {
		if _, fallbackErr := os.Stat(filepath.Join("web", "index.html")); fallbackErr == nil {
			webDir = "./web"
		}
	}
	path := r.URL.Path
	if path == "" || path == "/" || filepath.Ext(path) == "" {
		path = "/index.html"
	}
	file := filepath.Join(webDir, filepath.FromSlash(strings.TrimPrefix(path, "/")))
	if !safePath(webDir, file) {
		errorJSON(w, http.StatusNotFound, "Not Found")
		return
	}
	if info, err := os.Stat(file); err == nil && !info.IsDir() {
		if path == "/index.html" {
			a.serveIndex(w, r, file)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, file)
		return
	}
	// A path that carries an extension but names no file still gets the client
	// shell, and the client decides what to do with it.
	a.serveIndex(w, r, filepath.Join(webDir, "index.html"))
}

// serveIndex hands over the client shell with this page's link preview in it.
// The shell is read per request rather than cached: the preview depends on the
// address being opened and on settings an administrator can change at any
// moment, and no browser re-fetches the shell it already has.
func (a *App) serveIndex(w http.ResponseWriter, r *http.Request, file string) {
	page, err := os.ReadFile(file)
	if err != nil {
		errorJSON(w, http.StatusNotFound, "Not Found")
		return
	}
	page = a.annotatePage(page, r)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Length", strconv.Itoa(len(page)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(page)
}

package main

import (
	"image/color"
	"net/http"
	"net/http/httptest"
	"testing"
)

// A photo is user content. The media routes read it from storage for every
// request, so no browser or shared cache keeps a copy to hand back.
func TestPublicMediaIsNotCached(t *testing.T) {
	app := newTestApp(t)
	insertTestPhoto(t, app, "open", "Open", "")
	writeTestPicture(t, app, "photos/open.jpg", color.RGBA{0x33, 0x66, 0x99, 0xff})

	for _, target := range []string{
		"/image/photos/open.jpg",
		"/storage/photos/open.jpg",
		"/thumb/photos/open.jpg",
	} {
		response := httptest.NewRecorder()
		app.ServeHTTP(response, httptest.NewRequest(http.MethodGet, target, nil))
		if response.Code != http.StatusOK {
			t.Fatalf("%s status = %d", target, response.Code)
		}
		if cache := response.Header().Get("Cache-Control"); cache != "no-store" {
			t.Fatalf("%s cache-control = %q, want no-store", target, cache)
		}
	}
}

// Settings are user data: the answer is produced for the request that asks for
// it and is not stored on the way back.
func TestPublicSettingsAreNotCached(t *testing.T) {
	app := newTestApp(t)
	response := httptest.NewRecorder()
	app.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/system/settings/all", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("settings status = %d", response.Code)
	}
	if cache := response.Header().Get("Cache-Control"); cache != "no-store" {
		t.Fatalf("settings cache-control = %q, want no-store", cache)
	}
}

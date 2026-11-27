package main

import (
 "context"
 "errors"
 "net/http"
 "net/http/httptest"
 "testing"
)

type aiTabFailingDeleteStorage struct { Storage; fail bool }
func (s *aiTabFailingDeleteStorage) Delete(ctx context.Context, key string) error {
 if s.fail { return errors.New("object store unavailable") }
 return s.Storage.Delete(ctx,key)
}

func TestAiTabPhotoDeletePreservesRecordUntilStorageSucceeds(t *testing.T) {
 app:=newTestApp(t)
 if _,err:=app.storage.Create(context.Background(),"photos/private.jpg",[]byte("owned photo"),"image/jpeg");err!=nil { t.Fatal(err) }
 if _,err:=app.db.Exec(`INSERT INTO photos(id,title,storage_key,thumbnail_key) VALUES('owned','Owned','photos/private.jpg','')`);err!=nil { t.Fatal(err) }
 storage:=&aiTabFailingDeleteStorage{Storage:app.storage,fail:true};app.storage=storage
 response:=httptest.NewRecorder();app.ServeHTTP(response,adminRequest(t,app,http.MethodDelete,"/api/photos/owned",nil))
 if response.Code!=http.StatusBadGateway { t.Fatalf("storage outage returned %d",response.Code) }
 var count int
 if err:=app.db.QueryRow(`SELECT count(*) FROM photos WHERE id='owned'`).Scan(&count);err!=nil||count!=1 { t.Fatalf("photo was lost after storage outage: count=%d err=%v",count,err) }
 storage.fail=false
 response=httptest.NewRecorder();app.ServeHTTP(response,adminRequest(t,app,http.MethodDelete,"/api/photos/owned",nil))
 if response.Code!=http.StatusOK { t.Fatalf("retry returned %d: %s",response.Code,response.Body.String()) }
 if err:=app.db.QueryRow(`SELECT count(*) FROM photos WHERE id='owned'`).Scan(&count);err!=nil||count!=0 { t.Fatalf("successful delete retained photo: count=%d err=%v",count,err) }
}

import {get} from 'node:http';
function status(port, host, path) {
  return new Promise((ok, fail) => {
    const request = get({hostname:'127.0.0.1', port, path, headers:{host:`${host}:${port}`}}, response => {
      response.resume(); ok(response.statusCode);
    });
    request.setTimeout(4000,()=>request.destroy(new Error('preview health timeout')));
    request.on('error',fail);
  });
}
const [api, frame, login] = await Promise.all([
  status(19442,'localhost','/healthz'), status(19443,'127.0.0.1','/example.counter/1.0.1/'),
  status(19444,'open.localhost','/local-login'),
]);
if (api !== 200 || ![302,403].includes(frame) || login !== 200) { console.error({api,frame,login}); process.exitCode=1; }

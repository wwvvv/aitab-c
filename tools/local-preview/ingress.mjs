// Docker Desktop suppresses port publishing for internal-only bridges. This
// credential-free relay has no configurable destination and cannot route IP.
import net from 'node:net';
for (const port of [19442,19443,19444,19000]) {
  net.createServer(client => {
    const server=net.connect(port,'node');
    client.on('error',()=>server.destroy()); server.on('error',()=>client.destroy());
    client.on('close',()=>server.destroy()); server.on('close',()=>client.destroy());
    client.pipe(server).pipe(client);
  }).listen(port,'0.0.0.0');
}

import  { createServer }from 'node:http';

const server = createServer((req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/plain');
  res.end('Hello Modular World' );
});

server.listen(() => {
  console.log("Die Anwendung läuft...");
});

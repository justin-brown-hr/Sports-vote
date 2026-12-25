// Runs the app on this PC, to try things out. Online, Vercel does this with api/index.js and the
// files in public/.
//
// Optional environment variables:
//   PORT       the port to listen on (3000)
//   HOST       set it to 0.0.0.0 to let other PCs in your network connect (127.0.0.1)
//   DATA_FILE  where to keep the data (data/sports-vote.json)

import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { isPrivate, ownAddresses } from '../src/addresses.js';
import { createApp } from '../src/app.js';
import { createLocalServer } from '../src/local-server.js';
import { openFileStore } from '../src/store.js';

const { HOST = '127.0.0.1', PORT = 3000 } = process.env;
const dataFile =
  process.env.DATA_FILE ?? path.join(import.meta.dirname, '..', 'data', 'sports-vote.json');

const store = openFileStore(dataFile);
const setupCode = randomBytes(8).toString('hex');
const server = createLocalServer(createApp({ store, setupCode }));

server.on('error', ({ code, message }) => {
  const portInUse = `Port ${PORT} is already in use. Set PORT to another number.`;
  console.error(code === 'EADDRINUSE' ? portInUse : message);
  process.exit(1);
});

server.listen(Number(PORT), HOST, async () => {
  const others = HOST === '0.0.0.0' ? ownAddresses(networkInterfaces()) : [];
  console.log('Sports Vote is running at:');
  for (const address of ['localhost', ...others]) console.log(`  http://${address}:${PORT}`);

  const { admin } = await store.read();
  const isNew = !admin.passwordHash;
  console.log(isNew ? '\nCreate the admin account at:' : '\nIf the admin password is lost, open:');
  console.log(`  http://localhost:${PORT}/setup#${setupCode}`);

  const open = others.filter((address) => !isPrivate(address));
  if (open.length > 0) {
    console.log(`\nWARNING: ${open.join(' and ')} is a public internet address.`);
    console.log('Strangers may be able to open the app, and passwords are sent unencrypted.');
  }
});

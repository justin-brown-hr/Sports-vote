// Runs the app on this PC, to try things out. Online, Vercel does this with api/index.js and the
// files in public/.
//
// Optional environment variables:
//   PORT         the port to listen on (3000)
//   HOST         set it to 0.0.0.0 to let other PCs in your network connect (127.0.0.1)
//   DATA_FOLDER  where to keep the data (data)

import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { isPrivate, ownAddresses } from '../src/addresses.js';
import { createApp } from '../src/app.js';
import { openFolder } from '../src/disk-files.js';
import { createLocalServer } from '../src/local-server.js';
import { openStore } from '../src/store.js';

const { HOST = '127.0.0.1', PORT = 3000 } = process.env;
const folder = process.env.DATA_FOLDER ?? path.join(import.meta.dirname, '..', 'data');

const server = createLocalServer(createApp({ store: openStore({ files: openFolder(folder) }) }));

server.on('error', ({ code, message }) => {
  const portInUse = `Port ${PORT} is already in use. Set PORT to another number.`;
  console.error(code === 'EADDRINUSE' ? portInUse : message);
  process.exit(1);
});

server.listen(Number(PORT), HOST, () => {
  const others = HOST === '0.0.0.0' ? ownAddresses(networkInterfaces()) : [];
  console.log('Sports Vote is running at:');
  for (const address of ['localhost', ...others]) console.log(`  http://${address}:${PORT}`);

  const open = others.filter((address) => !isPrivate(address));
  if (open.length > 0) {
    console.log(`\nWARNING: ${open.join(' and ')} is a public internet address.`);
    console.log('Strangers may be able to open the app, and passwords are sent unencrypted.');
  }
});

// Finds the addresses under which other PCs can open the app.

const virtualNetwork = /^(docker|br-|veth|virbr|vboxnet|vmnet|vEthernet)/i;

/** Lists this PC's own IPv4 addresses. Pass in the result of os.networkInterfaces(). */
export function ownAddresses(interfaces) {
  return Object.entries(interfaces)
    .filter(([name]) => !virtualNetwork.test(name))
    .flatMap(([, addresses]) => addresses)
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => address);
}

/** True for addresses that only work inside a home or office network. */
export function isPrivate(address) {
  const [first, second] = address.split('.').map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254) ||
    (first === 100 && second >= 64 && second <= 127)
  );
}

// Reads the models that the scripts in tools/ write: a packed file with a line of JSON first, and rows of numbers after it.

export function readPack(data) {
  const length = new DataView(data).getUint32(0, true);
  let at = 4 + length;
  return {
    head: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))),
    /* the next numbers. Type: the kind of array, like Int16Array */
    take(Type, count) {
      const row = new Type(data, at, count);
      at += row.byteLength;
      return row;
    },
  };
}

export async function fetchPack(url) {
  let data = await (await fetch(url)).arrayBuffer();
  const [a, b] = new Uint8Array(data, 0, 2);
  /* some servers unpack it on the way, others do not */
  if (a === 0x1f && b === 0x8b)
    data = await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
  return readPack(data);
}

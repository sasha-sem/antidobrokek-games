export interface PlayerPack {
  hash: string;
  videos: Blob[];
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const LOCAL_FILE = 0x04034b50;
const CENTRAL_DIRECTORY = 0x02014b50;

async function digest(data: BufferSource) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function readPlayerPack(
  file: Blob, expectedHash: string, onProgress: (checked: number, total: number) => void,
): Promise<PlayerPack> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Открой игру по HTTPS, чтобы проверить пак игрока");
  }
  const invalid = () => new Error("Выбери исходный ZIP-пак игрока (*-player.zip)");
  let offset = 0;

  // Pack Builder writes uncompressed entries, so a video can be a slice of
  // the selected file. Only the video currently being checked enters memory.
  const readEntry = async (expectedName: string) => {
    const bytes = await file.slice(offset, offset + 30).arrayBuffer();
    if (bytes.byteLength !== 30) throw invalid();
    const header = new DataView(bytes);
    const flags = header.getUint16(6, true);
    const size = header.getUint32(18, true);
    const nameLength = header.getUint16(26, true);
    const dataStart = offset + 30 + nameLength + header.getUint16(28, true);
    if (
      header.getUint32(0, true) !== LOCAL_FILE || (flags & ~0x800) !== 0 ||
      header.getUint16(8, true) !== 0 || size !== header.getUint32(22, true) ||
      nameLength !== expectedName.length || size === 0 || dataStart + size > file.size
    ) throw invalid();
    const name = decoder.decode(await file.slice(offset + 30, offset + 30 + nameLength).arrayBuffer());
    if (name !== expectedName) throw invalid();
    offset = dataStart + size;
    return file.slice(dataStart, offset, "video/mp4");
  };

  const manifest = await readEntry("player-pack.json");
  if (manifest.size > 8192) throw invalid();
  let info: { schema_version?: unknown; pack_id?: unknown; sha256?: unknown } | null;
  try {
    info = JSON.parse(await manifest.text());
  } catch {
    throw invalid();
  }
  if (
    info?.schema_version !== 1 || typeof info.pack_id !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(info.pack_id) ||
    !Array.isArray(info.sha256) || info.sha256.length < 1 || info.sha256.length > 50 ||
    !info.sha256.every((hash) => typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash))
  ) throw invalid();

  const hash = await digest(new TextEncoder().encode([info.pack_id, ...info.sha256].join("\n")));
  if (hash !== expectedHash) throw new Error("Этот пак игрока относится к другой игре");

  const videos: Blob[] = [];
  onProgress(0, info.sha256.length);
  for (const [index, expected] of info.sha256.entries()) {
    const video = await readEntry(`videos/${index + 1}.mp4`);
    if (await digest(await video.arrayBuffer()) !== expected) {
      throw new Error(`Видео №${index + 1} повреждено. Скачай пак заново`);
    }
    videos.push(video);
    onProgress(index + 1, info.sha256.length);
  }
  const footer = await file.slice(offset, offset + 4).arrayBuffer();
  if (footer.byteLength !== 4 || new DataView(footer).getUint32(0, true) !== CENTRAL_DIRECTORY) throw invalid();
  return { videos, hash };
}

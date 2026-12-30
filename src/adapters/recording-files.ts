import { gunzipSync, unzipSync } from "fflate";
import { UnreadableFile, type RecordingReader } from "../core/ports.ts";
import { fitFiles } from "./fit-files.ts";
import { xmlFiles } from "./xml-files.ts";

const MAX_UNPACKED = 50_000_000;
const startsWith = (file: Uint8Array, ...bytes: number[]) => bytes.every((b, i) => file[i] === b);

/**
 * Asks each reader in turn, so a new format is one more reader here. Garmin
 * exports the original file in a ZIP, and Strava uses gzip, so both are unpacked first.
 */
export const recordingFiles = (readers: RecordingReader[] = [fitFiles(), xmlFiles()]): RecordingReader => ({
  async read(packed) {
    const file = unpack(packed);
    for (const reader of readers) {
      const found = await reader.read(file);
      if (found) return found;
    }
    return null;
  },
});

function unpack(file: Uint8Array): Uint8Array {
  try {
    if (startsWith(file, 0x1f, 0x8b)) {
      // The unpacked size is in the last four bytes.
      const size = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(file.length - 4, true);
      if (size > MAX_UNPACKED) throw new Error();
      return gunzipSync(file);
    }
    if (startsWith(file, 0x50, 0x4b)) {
      const files = Object.values(unzipSync(file, { filter: (f) => /\.(fit|gpx|tcx)$/i.test(f.name) && f.originalSize <= MAX_UNPACKED }));
      if (files.length !== 1) throw new UnreadableFile(files.length ? "This ZIP has several recordings. Add them one at a time." : "This ZIP has no FIT, GPX or TCX file.");
      return files[0]!;
    }
  } catch (e) {
    if (e instanceof UnreadableFile) throw e;
    throw new UnreadableFile("This file could not be unpacked.");
  }
  return file;
}

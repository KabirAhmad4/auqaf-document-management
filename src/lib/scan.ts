import { Socket } from "node:net";

export type ScanResult = { status: "CLEAN" } | { status: "INFECTED"; signature: string } | { status: "UNAVAILABLE"; reason: string };

/** Scans a buffer with ClamAV clamd using the INSTREAM protocol. */
export function scanBuffer(buf: Buffer, timeoutMs = 60_000): Promise<ScanResult> {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host) return Promise.resolve({ status: "UNAVAILABLE", reason: "CLAMAV_HOST not configured" });

  return new Promise((resolve) => {
    const sock = new Socket();
    let response = "";
    let done = false;
    const finish = (r: ScanResult) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(r);
    };
    sock.setTimeout(timeoutMs, () => finish({ status: "UNAVAILABLE", reason: "scanner timeout" }));
    sock.on("error", (e) => finish({ status: "UNAVAILABLE", reason: e.message }));
    sock.on("data", (d) => (response += d.toString()));
    sock.on("end", () => {
      const r = response.replace(/\0/g, "").trim();
      if (/OK$/.test(r)) finish({ status: "CLEAN" });
      else if (/FOUND$/.test(r)) finish({ status: "INFECTED", signature: r.replace(/^stream:\s*/, "").replace(/\s*FOUND$/, "") });
      else finish({ status: "UNAVAILABLE", reason: r || "no response" });
    });
    sock.connect(port, host, () => {
      sock.write("zINSTREAM\0");
      const CHUNK = 64 * 1024;
      for (let i = 0; i < buf.length; i += CHUNK) {
        const chunk = buf.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4)); // zero-length chunk terminates the stream
    });
  });
}

export const scanRequired = () => process.env.MALWARE_SCAN_REQUIRED !== "false";

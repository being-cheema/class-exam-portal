// Sealed class lists: AES-256-GCM with a key stretched from a passphrase by scrypt.
// The repository is public, so only these .enc files are committed, never the plain lists.
import crypto from "node:crypto";

const KDF = { N: 1 << 17, r: 8, p: 1 }; // ~0.3 s and 128 MB per guess: slow to brute-force
const maxmem = 256 * 1024 * 1024;

function key(passphrase, salt, kdf) {
  return crypto.scryptSync(passphrase.normalize("NFKC"), salt, 32, { ...kdf, maxmem });
}

/** data: any JSON value. Returns the text of a .enc file. */
export function seal(data, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(passphrase, salt, KDF), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data), "utf8"), c.final()]);
  return JSON.stringify(
    {
      format: "sealed-roster/1",
      note: "Encrypted class list. Opened by `npm run setup` with the teacher's passphrase.",
      kdf: { name: "scrypt", ...KDF, salt: salt.toString("base64") },
      cipher: { name: "aes-256-gcm", iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64") },
      data: body.toString("base64"),
    },
    null,
    2,
  ) + "\n";
}

/** Throws "Wrong passphrase" when the passphrase does not open the file. */
export function unseal(text, passphrase) {
  const f = JSON.parse(text);
  if (f.format !== "sealed-roster/1") throw new Error("Not a sealed roster file");
  const { N, r, p, salt } = f.kdf;
  const d = crypto.createDecipheriv("aes-256-gcm", key(passphrase, Buffer.from(salt, "base64"), { N, r, p }), Buffer.from(f.cipher.iv, "base64"));
  d.setAuthTag(Buffer.from(f.cipher.tag, "base64"));
  try {
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, "base64")), d.final()]).toString("utf8"));
  } catch {
    throw new Error("Wrong passphrase");
  }
}

/** A passphrase that is easy to read aloud and type: 6 groups of 4 letters/digits (~124 bits). */
export function newPassphrase() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
  const groups = [];
  for (let g = 0; g < 6; g++) {
    let s = "";
    for (let i = 0; i < 4; i++) s += abc[crypto.randomInt(abc.length)];
    groups.push(s);
  }
  return groups.join("-");
}

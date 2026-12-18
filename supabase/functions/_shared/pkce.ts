// The proof key a sign-in carries when its provider requires one (PKCE, RFC 7636). The verifier is
// never stored and never leaves the function: it is worked out from the sign-in's single-use nonce
// and the state secret, so the callback can work it out again from the state it verified, and
// nobody who only sees the state (which travels through the browser) can. The provider is sent the
// challenge, the SHA-256 of the verifier, at the start and the verifier itself only with the code,
// server to server. Pure, so it is tested outside the function.
import { toBase64Url } from "./bytes.ts";

const encoder = new TextEncoder();

// 32 bytes as base64url: 43 characters of the unreserved set, the length the rule asks for.
export async function pkceVerifier(nonce: string, secret: string): Promise<string> {
  if (!nonce || !secret) throw new Error("The proof key needs a nonce and a secret.");
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`pkce:${nonce}`))));
}

// The S256 challenge for a verifier.
export async function pkceChallenge(verifier: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
}

/** The password in front of what's online only for testing: the test copy and the space test. */

export const PASS_PAGE = "/test-pass";
const COOKIE = "bardcast_test_pass";
const THIRTY_DAYS = 30 * 24 * 60 * 60;

/** What the cookie holds: proof of the password, not the password. Changing the password shuts everyone out. */
async function proofOf(password: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = new Uint8Array(await crypto.subtle.sign("HMAC", key, text.encode("bardcast test copy")));
  return Array.from(signed, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Takes as long whether they differ early or late. Both are proofs, so the same length. */
function same(a: string, b: string): boolean {
  let differ = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) differ |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return differ === 0;
}

export async function passMatches(given: string, password: string): Promise<boolean> {
  // An empty key can't be imported, and is never right.
  return given.trim() !== "" && same(await proofOf(given.trim()), await proofOf(password));
}

export async function hasPass(request: Request, password: string): Promise<boolean> {
  const value = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]+)`).exec(request.headers.get("cookie") ?? "")?.[1];
  return value !== undefined && same(value, await proofOf(password));
}

export async function passCookie(password: string): Promise<string> {
  return `${COOKIE}=${await proofOf(password)}; Path=/; Max-Age=${THIRTY_DAYS}; HttpOnly; Secure; SameSite=Lax`;
}

const ABOUT = "This is for trying things out. Nothing here is real, and anyone with the password can see it.";

export function passPage(next: string, problem = "", about = ABOUT): Response {
  const attribute = next.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Bardcast test copy</title>
<style>body{font:17px/1.5 system-ui;max-width:26rem;margin:3rem auto;padding:0 1rem}input,button{font:inherit;padding:.6rem;width:100%;box-sizing:border-box;margin-top:.5rem}</style>
<h1>Bardcast test copy</h1><p>${about}</p>
<form method="post" action="${PASS_PAGE}"><label>Password<input name="password" type="password" autocomplete="current-password" autofocus required></label>
<input type="hidden" name="next" value="${attribute}"><p role="alert">${problem}</p><button>Come in</button></form></html>`;
  return new Response(page, { status: 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

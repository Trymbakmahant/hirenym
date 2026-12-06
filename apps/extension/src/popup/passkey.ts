// The authenticator's PRF secret wraps the local unlock passcode. A successful
// WebAuthn assertion without a PRF result is not sufficient to open the vault.
type Binding = { id: number[]; salt: number[]; iv: number[]; cipher: number[] };
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
async function wrappingKey(id: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>) {
  const credential = await navigator.credentials.get({ publicKey: {
    challenge: random(32), allowCredentials: [{ type:'public-key', id }], userVerification:'required',
    extensions: { prf: { eval: { first:salt } } } as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  const secret = (credential?.getClientExtensionResults() as {prf?: {results?: { first:ArrayBuffer }}})?.prf?.results?.first;
  if (!secret) throw Error('This authenticator cannot unlock an encrypted vault. Use your passcode.');
  return crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt','decrypt']);
}
export async function enrollPasskey(account: string, passcode: string) {
  const credential = await navigator.credentials.create({ publicKey: {
    rp:{name:'HirePros testnet wallet'}, user:{id:random(32),name:account,displayName:'HirePros wallet'},
    challenge:random(32), pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{userVerification:'required'}, extensions:{prf:{}} as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  if (!credential) throw Error('No passkey created.');
  const id = new Uint8Array(credential.rawId), salt = random(32), iv = random(12);
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv},await wrappingKey(id,salt),new TextEncoder().encode(passcode));
  await chrome.storage.local.set({walletPasskey:{id:[...id],salt:[...salt],iv:[...iv],cipher:[...new Uint8Array(cipher)]}});
}
export async function usePasskey() {
  const {walletPasskey:b} = await chrome.storage.local.get('walletPasskey') as {walletPasskey?:Binding};
  if (!b) throw Error('No passkey on this device.');
  const key = await wrappingKey(Uint8Array.from(b.id),Uint8Array.from(b.salt));
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(b.iv)},key,Uint8Array.from(b.cipher)));
}

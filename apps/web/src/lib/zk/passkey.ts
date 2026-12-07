export interface LocalPasskeyRecord {
  credentialId: string;
  label: string;
  createdAt: string;
}

const PASSKEY_STORAGE = "masquerade:local-passkey:v1";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function"
  );
}

export function loadLocalPasskey(): LocalPasskeyRecord | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(PASSKEY_STORAGE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LocalPasskeyRecord>;
    if (parsed.credentialId && parsed.label) {
      return {
        credentialId: parsed.credentialId,
        label: parsed.label,
        createdAt: parsed.createdAt || "",
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearLocalPasskey(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(PASSKEY_STORAGE);
  }
}

/**
 * Invokes native WebAuthn `navigator.credentials.create` using the same
 * discoverable credential parameters as Stellar `passkey-kit` (omitting strict
 * `authenticatorAttachment: "platform"` so Linux browsers without a platform
 * biometric store still show phone/USB instead of rejecting outright, while
 * `hints: ["client-device"]` prioritizes saving on-device where supported).
 */
export async function createLocalPasskey(
  label: string
): Promise<LocalPasskeyRecord> {
  if (!isWebAuthnSupported()) {
    throw new Error(
      "WebAuthn Passkeys are unavailable in this browser context."
    );
  }

  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));

  const options = {
    publicKey: {
      challenge,
      rp: { name: "Masquerade" },
      user: {
        id: userId,
        name: label.toLowerCase().replace(/\s+/g, "-"),
        displayName: label,
      },
      pubKeyCredParams: [
        { type: "public-key" as const, alg: -7 },
        { type: "public-key" as const, alg: -257 },
      ],
      authenticatorSelection: {
        residentKey: "required" as const,
        userVerification: "preferred" as const,
      },
      hints: ["client-device"],
      timeout: 60000,
    },
  } as CredentialCreationOptions;

  const credential = (await navigator.credentials.create(
    options
  )) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Passkey creation was cancelled.");
  }

  const record: LocalPasskeyRecord = {
    credentialId: toBase64Url(new Uint8Array(credential.rawId)),
    label,
    createdAt: new Date().toISOString(),
  };
  window.localStorage.setItem(PASSKEY_STORAGE, JSON.stringify(record));
  return record;
}

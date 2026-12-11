import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Supported IPFS storage modes:
 * - `"local"`: offline content-addressed CIDv1 store on disk for local testing (NOT a live IPFS node/network).
 * - `"kubo"`: real IPFS Kubo daemon via HTTP RPC API & gateway.
 * - `"pinata"`: real public IPFS network via Pinata Pinning API & gateways.
 */
export type IpfsMode = "local" | "kubo" | "pinata";

export interface IpfsConnectivityResult {
  ok: boolean;
  mode: IpfsMode;
  isRealIpfs: boolean;
  details: string;
}

export interface CampaignMetadataInput {
  title: string;
  description: string;
  category: string;
  image?: string;
  createdAt?: string;
}

export interface CampaignMetadata {
  schemaVersion: "1.0.0";
  title: string;
  description: string;
  category: string;
  image?: string;
  createdAt: string;
}

export interface IpfsConfig {
  mode: IpfsMode;
  storeDir: string;
  apiUrl: string;
  gatewayUrl: string;
  pinataJwt: string;
  pinataGatewayUrl: string;
}

export interface IpfsUploadResult {
  cid: string;
  gatewayUrl: string;
  mode: IpfsMode;
  metadata: CampaignMetadata;
  raw: string;
  sizeBytes: number;
}

export class IpfsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IpfsValidationError";
  }
}

export class IpfsNotFoundError extends Error {
  constructor(cid: string) {
    super(`IPFS object not found for CID: ${cid}`);
    this.name = "IpfsNotFoundError";
  }
}

export class IpfsIntegrityError extends Error {
  constructor(expectedCid: string, actualCid: string) {
    super(`IPFS CID integrity mismatch: expected ${expectedCid}, computed ${actualCid}`);
    this.name = "IpfsIntegrityError";
  }
}

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const CID_SAFE_PATTERN = /^[a-zA-Z0-9]{10,128}$/;

/**
 * Encodes bytes to RFC 4648 lowercase base32 without padding, as required by IPFS multibase 'b'.
 */
function encodeBase32Lower(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
  }

  return output;
}

/**
 * Computes a spec-compliant IPFS CIDv1 (raw codec 0x55, SHA-256 multihash 0x12 0x20, base32lower multibase 'b').
 * Produces `bafkrei...` identifiers matching `ipfs add --cid-version=1 --raw-leaves`.
 */
export function computeCidV1(data: Buffer | Uint8Array | string): string {
  const payload = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  const digest = crypto.createHash("sha256").update(payload).digest();

  // CIDv1 binary header: [version=0x01, codec=0x55 (raw), hashFn=0x12 (sha2-256), digestLen=0x20 (32)]
  const cidBytes = Buffer.allocUnsafe(4 + digest.length);
  cidBytes[0] = 0x01;
  cidBytes[1] = 0x55;
  cidBytes[2] = 0x12;
  cidBytes[3] = 0x20;
  digest.copy(cidBytes, 4);

  return `b${encodeBase32Lower(cidBytes)}`;
}

/**
 * Verifies that raw content matches the expected raw-codec CIDv1.
 */
export function verifyCid(cid: string, rawContent: Buffer | Uint8Array | string): boolean {
  if (!cid || typeof cid !== "string") {
    return false;
  }
  const computed = computeCidV1(rawContent);
  return computed === cid.trim();
}

/**
 * Validates and normalizes campaign metadata into a canonical schema object.
 */
export function canonicalizeMetadata(input: CampaignMetadataInput): CampaignMetadata {
  if (!input || typeof input !== "object") {
    throw new IpfsValidationError("Metadata payload must be an object");
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const image = typeof input.image === "string" ? input.image.trim() : "";
  const createdAtRaw = typeof input.createdAt === "string" ? input.createdAt.trim() : "";

  if (!title || title.length > 160) {
    throw new IpfsValidationError("Field 'title' is required and must be 1..160 characters");
  }
  if (!description || description.length > 4000) {
    throw new IpfsValidationError("Field 'description' is required and must be 1..4000 characters");
  }
  if (!category || category.length > 64) {
    throw new IpfsValidationError("Field 'category' is required and must be 1..64 characters");
  }
  if (image.length > 512) {
    throw new IpfsValidationError("Field 'image' must be at most 512 characters");
  }

  let createdAt: string;
  if (createdAtRaw) {
    const parsed = Date.parse(createdAtRaw);
    if (Number.isNaN(parsed)) {
      throw new IpfsValidationError("Field 'createdAt' must be a valid ISO-8601 date string");
    }
    createdAt = new Date(parsed).toISOString();
  } else {
    createdAt = new Date().toISOString();
  }

  const canonical: CampaignMetadata = {
    schemaVersion: "1.0.0",
    title,
    description,
    category,
    ...(image ? { image } : {}),
    createdAt
  };

  return canonical;
}

/**
 * Serializes canonical campaign metadata deterministically to UTF-8 JSON.
 */
export function serializeMetadata(metadata: CampaignMetadata): string {
  const ordered: Record<string, string> = {
    schemaVersion: metadata.schemaVersion,
    title: metadata.title,
    description: metadata.description,
    category: metadata.category
  };
  if (metadata.image) {
    ordered.image = metadata.image;
  }
  ordered.createdAt = metadata.createdAt;
  return JSON.stringify(ordered);
}

function validateCidFormat(cid: string): string {
  const normalized = typeof cid === "string" ? cid.trim() : "";
  if (!CID_SAFE_PATTERN.test(normalized)) {
    throw new IpfsValidationError(`Invalid IPFS CID format: ${cid}`);
  }
  return normalized;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export function getIpfsConfig(overrides?: Partial<IpfsConfig>): IpfsConfig {
  const rawMode = (overrides?.mode ?? process.env.IPFS_MODE ?? "local").toLowerCase();
  const mode: IpfsMode =
    rawMode === "kubo" || rawMode === "pinata" || rawMode === "local" ? rawMode : "local";

  const port = process.env.INDEXER_PORT || "4000";
  const defaultGateway =
    mode === "pinata"
      ? "https://gateway.pinata.cloud/ipfs"
      : mode === "kubo"
        ? "http://127.0.0.1:8080/ipfs"
        : `http://127.0.0.1:${port}/ipfs`;

  return {
    mode,
    storeDir: overrides?.storeDir ?? process.env.IPFS_STORE_DIR ?? path.resolve(process.cwd(), ".ipfs-store"),
    apiUrl: trimTrailingSlash(overrides?.apiUrl ?? process.env.IPFS_API_URL ?? "http://127.0.0.1:5001"),
    gatewayUrl: trimTrailingSlash(overrides?.gatewayUrl ?? process.env.IPFS_GATEWAY_URL ?? defaultGateway),
    pinataJwt: overrides?.pinataJwt ?? process.env.PINATA_JWT ?? "",
    pinataGatewayUrl: trimTrailingSlash(
      overrides?.pinataGatewayUrl ?? process.env.PINATA_GATEWAY_URL ?? "https://gateway.pinata.cloud/ipfs"
    )
  };
}

/**
 * Returns true when backed by a real IPFS daemon or pinning network ("kubo" or "pinata").
 * Returns false for "local", which is an offline content-addressed CIDv1 store for local testing,
 * NOT a live IPFS node or network.
 */
export function isRealIpfsMode(mode?: IpfsMode): boolean {
  const resolvedMode = mode ?? getIpfsConfig().mode;
  return resolvedMode === "kubo" || resolvedMode === "pinata";
}

/**
 * Verifies strict CIDv1 raw-codec (bafkrei...) integrity by recomputing SHA-256 CIDv1.
 * Valid dag-pb CIDs returned by Pinata/Kubo (bafy... or Qm...) are accepted without false mismatch errors.
 */
function verifyRawCidIntegrity(cid: string, raw: string): void {
  if (cid.startsWith("bafkrei")) {
    const computed = computeCidV1(raw);
    if (computed !== cid) {
      throw new IpfsIntegrityError(cid, computed);
    }
  }
}

export class IpfsService {
  private readonly config: IpfsConfig;

  constructor(configOverrides?: Partial<IpfsConfig>) {
    this.config = getIpfsConfig(configOverrides);
  }

  public getMode(): IpfsMode {
    return this.config.mode;
  }

  public isRealIpfs(): boolean {
    return isRealIpfsMode(this.config.mode);
  }

  public getConfig(): IpfsConfig {
    return { ...this.config };
  }

  public getGatewayBaseUrl(): string {
    return this.config.mode === "pinata" ? this.config.pinataGatewayUrl : this.config.gatewayUrl;
  }

  public getGatewayUrl(cid: string): string {
    const safeCid = validateCidFormat(cid);
    return `${this.getGatewayBaseUrl()}/${safeCid}`;
  }

  public async checkConnectivity(): Promise<IpfsConnectivityResult> {
    const mode = this.config.mode;

    if (mode === "local") {
      try {
        fs.mkdirSync(this.config.storeDir, { recursive: true });
        const probeFile = path.join(
          this.config.storeDir,
          `.connectivity-probe-${process.pid}-${Date.now()}`
        );
        fs.writeFileSync(probeFile, "ok", "utf8");
        fs.rmSync(probeFile, { force: true });
        return {
          ok: true,
          mode: "local",
          isRealIpfs: false,
          details: "Local offline CIDv1 store (not connected to a live IPFS daemon/network)"
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          mode: "local",
          isRealIpfs: false,
          details: `Local offline CIDv1 store directory is not writable (${this.config.storeDir}): ${message}`
        };
      }
    }

    if (mode === "kubo") {
      const endpoint = `${this.config.apiUrl}/api/v0/version`;
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          signal: AbortSignal.timeout(5_000)
        });
        if (!response.ok) {
          const text = await response.text().catch(() => "");
          return {
            ok: false,
            mode: "kubo",
            isRealIpfs: true,
            details: `Kubo RPC responded with HTTP ${response.status} at ${endpoint}${
              text ? `: ${text.slice(0, 160)}` : ""
            }`
          };
        }
        const data = (await response.json()) as { Version?: string };
        const version = data.Version || "unknown";
        return {
          ok: true,
          mode: "kubo",
          isRealIpfs: true,
          details: `Connected to Kubo IPFS node at ${this.config.apiUrl} (version ${version})`
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          mode: "kubo",
          isRealIpfs: true,
          details: `Cannot reach Kubo IPFS RPC at ${endpoint}: ${message}`
        };
      }
    }

    // mode === "pinata"
    if (!this.config.pinataJwt) {
      return {
        ok: false,
        mode: "pinata",
        isRealIpfs: true,
        details: "PINATA_JWT environment variable is required when IPFS_MODE=pinata"
      };
    }

    const endpoint = "https://api.pinata.cloud/data/testAuthentication";
    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.config.pinataJwt}`,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(8_000)
      });

      if (!response.ok) {
        return {
          ok: false,
          mode: "pinata",
          isRealIpfs: true,
          details: `Pinata authentication failed (HTTP ${response.status})`
        };
      }

      const data = (await response.json().catch(() => ({}))) as { message?: string };
      const authMessage = data.message || "Authenticated";
      return {
        ok: true,
        mode: "pinata",
        isRealIpfs: true,
        details: `Pinata API authenticated: ${authMessage}`
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        mode: "pinata",
        isRealIpfs: true,
        details: `Failed to reach Pinata API: ${message}`
      };
    }
  }

  public async uploadMetadata(input: CampaignMetadataInput): Promise<IpfsUploadResult> {
    const metadata = canonicalizeMetadata(input);
    const raw = serializeMetadata(metadata);
    const sizeBytes = Buffer.byteLength(raw, "utf8");

    if (this.config.mode === "local") {
      const cid = computeCidV1(raw);
      fs.mkdirSync(this.config.storeDir, { recursive: true });
      const filePath = path.join(this.config.storeDir, `${cid}.json`);
      fs.writeFileSync(filePath, raw, { encoding: "utf8" });

      return {
        cid,
        gatewayUrl: this.getGatewayUrl(cid),
        mode: "local",
        metadata,
        raw,
        sizeBytes
      };
    }

    if (this.config.mode === "kubo") {
      return this.uploadToKubo(metadata, raw, sizeBytes);
    }

    return this.uploadToPinata(metadata, raw, sizeBytes);
  }

  public async fetchRaw(cid: string): Promise<string> {
    const safeCid = validateCidFormat(cid);

    if (this.config.mode === "local") {
      const filePath = path.join(this.config.storeDir, `${safeCid}.json`);
      if (!fs.existsSync(filePath)) {
        throw new IpfsNotFoundError(safeCid);
      }
      const raw = fs.readFileSync(filePath, "utf8");
      verifyRawCidIntegrity(safeCid, raw);
      return raw;
    }

    if (this.config.mode === "kubo") {
      return this.fetchFromKubo(safeCid);
    }

    return this.fetchFromPinata(safeCid);
  }

  private async fetchFromKubo(safeCid: string): Promise<string> {
    const gatewayUrl = `${this.config.gatewayUrl}/${safeCid}`;
    let gatewayError = "";
    let gatewayNotFound = false;

    try {
      const response = await fetch(gatewayUrl, {
        method: "GET",
        headers: { Accept: "application/json, text/plain" },
        signal: AbortSignal.timeout(10_000)
      });

      if (response.status === 200) {
        const raw = await response.text();
        verifyRawCidIntegrity(safeCid, raw);
        return raw;
      }

      if (response.status === 404) {
        gatewayNotFound = true;
      }
      gatewayError = `HTTP ${response.status}`;
    } catch (err) {
      gatewayError = err instanceof Error ? err.message : String(err);
    }

    const rpcUrl = `${this.config.apiUrl}/api/v0/cat?arg=${encodeURIComponent(safeCid)}`;
    try {
      const rpcResponse = await fetch(rpcUrl, {
        method: "POST",
        signal: AbortSignal.timeout(15_000)
      });

      if (rpcResponse.status === 200) {
        const raw = await rpcResponse.text();
        verifyRawCidIntegrity(safeCid, raw);
        return raw;
      }

      const rpcBody = await rpcResponse.text().catch(() => "");
      const lowerBody = rpcBody.toLowerCase();
      if (
        rpcResponse.status === 404 ||
        lowerBody.includes("not found") ||
        lowerBody.includes("no link named")
      ) {
        throw new IpfsNotFoundError(safeCid);
      }

      throw new Error(
        `Kubo fetch failed for ${safeCid} (gateway ${gatewayUrl}: ${gatewayError}; RPC ${rpcUrl}: HTTP ${rpcResponse.status})`
      );
    } catch (err) {
      if (err instanceof IpfsNotFoundError || err instanceof IpfsIntegrityError) {
        throw err;
      }
      if (gatewayNotFound) {
        throw new IpfsNotFoundError(safeCid);
      }
      const rpcError = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Kubo fetch failed for ${safeCid} (gateway ${gatewayUrl}: ${gatewayError}; RPC fallback: ${rpcError})`
      );
    }
  }

  private async fetchFromPinata(safeCid: string): Promise<string> {
    const primaryUrl = `${this.config.pinataGatewayUrl}/${safeCid}`;
    const fallbackBases = ["https://ipfs.io/ipfs", "https://dweb.link/ipfs"];
    const candidateUrls = [primaryUrl];
    for (const base of fallbackBases) {
      const candidate = `${base}/${safeCid}`;
      if (!candidateUrls.includes(candidate)) {
        candidateUrls.push(candidate);
      }
    }

    const errors: string[] = [];
    let anyNotFound = false;

    for (let i = 0; i < candidateUrls.length; i += 1) {
      const url = candidateUrls[i];
      const isPrimary = i === 0;
      try {
        const response = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json, text/plain" },
          signal: AbortSignal.timeout(15_000)
        });

        if (response.ok) {
          const raw = await response.text();
          verifyRawCidIntegrity(safeCid, raw);
          return raw;
        }

        if (response.status === 404) {
          if (isPrimary) {
            throw new IpfsNotFoundError(safeCid);
          }
          anyNotFound = true;
          errors.push(`${url}: HTTP 404`);
          continue;
        }

        // Non-404 error or 429 rate-limit -> fall back sequentially to public IPFS gateways
        errors.push(`${url}: HTTP ${response.status}`);
      } catch (err) {
        if (err instanceof IpfsNotFoundError || err instanceof IpfsIntegrityError) {
          throw err;
        }
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`${url}: ${message}`);
      }
    }

    if (anyNotFound) {
      throw new IpfsNotFoundError(safeCid);
    }

    throw new Error(`IPFS Pinata/public gateway fetch failed for ${safeCid}: ${errors.join("; ")}`);
  }

  public async fetchMetadata(cid: string): Promise<CampaignMetadata> {
    const raw = await this.fetchRaw(cid);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new IpfsValidationError(`IPFS content for ${cid} is not valid JSON`);
    }
    return canonicalizeMetadata(parsed as CampaignMetadataInput);
  }

  private async uploadToKubo(
    metadata: CampaignMetadata,
    raw: string,
    sizeBytes: number
  ): Promise<IpfsUploadResult> {
    const expectedCid = computeCidV1(raw);
    const endpoint = `${this.config.apiUrl}/api/v0/add?cid-version=1&raw-leaves=true&pin=true`;

    const form = new FormData();
    form.append("file", new Blob([raw], { type: "application/json" }), "metadata.json");

    const response = await fetch(endpoint, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(30_000)
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`Kubo IPFS upload failed (${response.status}): ${errorText}`);
    }

    const bodyText = await response.text();
    const firstLine = bodyText.trim().split("\n")[0];
    const parsed = JSON.parse(firstLine) as { Hash?: string };
    const cid = parsed.Hash ? validateCidFormat(parsed.Hash) : expectedCid;

    if (cid.startsWith("bafkrei") && cid !== expectedCid) {
      throw new IpfsIntegrityError(expectedCid, cid);
    }

    return {
      cid,
      gatewayUrl: this.getGatewayUrl(cid),
      mode: "kubo",
      metadata,
      raw,
      sizeBytes
    };
  }

  private async uploadToPinata(
    metadata: CampaignMetadata,
    raw: string,
    sizeBytes: number
  ): Promise<IpfsUploadResult> {
    if (!this.config.pinataJwt) {
      throw new IpfsValidationError("PINATA_JWT environment variable is required when IPFS_MODE=pinata");
    }

    const response = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.pinataJwt}`
      },
      body: JSON.stringify({
        pinataMetadata: {
          name: `crowdfund-${metadata.title.slice(0, 48)}`
        },
        pinataOptions: {
          cidVersion: 1
        },
        pinataContent: metadata
      }),
      signal: AbortSignal.timeout(30_000)
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`Pinata upload failed (${response.status}): ${errorText}`);
    }

    const parsed = (await response.json()) as { IpfsHash?: string };
    if (!parsed.IpfsHash) {
      throw new Error("Pinata response did not include IpfsHash");
    }

    const cid = validateCidFormat(parsed.IpfsHash);
    return {
      cid,
      gatewayUrl: this.getGatewayUrl(cid),
      mode: "pinata",
      metadata,
      raw,
      sizeBytes
    };
  }
}

export async function uploadMetadata(
  input: CampaignMetadataInput,
  configOverrides?: Partial<IpfsConfig>
): Promise<IpfsUploadResult> {
  const service = new IpfsService(configOverrides);
  return service.uploadMetadata(input);
}

export async function fetchMetadata(
  cid: string,
  configOverrides?: Partial<IpfsConfig>
): Promise<CampaignMetadata> {
  const service = new IpfsService(configOverrides);
  return service.fetchMetadata(cid);
}

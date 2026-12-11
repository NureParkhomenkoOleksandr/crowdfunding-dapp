import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export type IpfsMode = "local" | "kubo" | "pinata";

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

export class IpfsService {
  private readonly config: IpfsConfig;

  constructor(configOverrides?: Partial<IpfsConfig>) {
    this.config = getIpfsConfig(configOverrides);
  }

  public getMode(): IpfsMode {
    return this.config.mode;
  }

  public getConfig(): IpfsConfig {
    return { ...this.config };
  }

  public getGatewayUrl(cid: string): string {
    const safeCid = validateCidFormat(cid);
    const base =
      this.config.mode === "pinata" ? this.config.pinataGatewayUrl : this.config.gatewayUrl;
    return `${base}/${safeCid}`;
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
      if (safeCid.startsWith("bafkrei")) {
        const computed = computeCidV1(raw);
        if (computed !== safeCid) {
          throw new IpfsIntegrityError(safeCid, computed);
        }
      }
      return raw;
    }

    const url = this.getGatewayUrl(safeCid);
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json, text/plain" }
    });

    if (response.status === 404) {
      throw new IpfsNotFoundError(safeCid);
    }
    if (!response.ok) {
      throw new Error(`IPFS gateway request failed (${response.status}) for ${url}`);
    }

    const raw = await response.text();
    if (safeCid.startsWith("bafkrei")) {
      const computed = computeCidV1(raw);
      if (computed !== safeCid) {
        throw new IpfsIntegrityError(safeCid, computed);
      }
    }
    return raw;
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
      body: form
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
      })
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

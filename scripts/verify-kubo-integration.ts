import * as fs from "node:fs";
import * as path from "node:path";
import * as dotenv from "dotenv";
import { computeCidV1, IpfsService, serializeMetadata } from "../ipfs/ipfsService";

dotenv.config();

const EVIDENCE_DIR = path.resolve(process.cwd(), "evidence", "ipfs");
const JSON_OUT = path.join(EVIDENCE_DIR, "kubo-live-integration.json");
const TXT_OUT = path.join(EVIDENCE_DIR, "kubo-live-integration.txt");

async function main(): Promise<void> {
  const apiUrl = (process.env.IPFS_API_URL || "http://127.0.0.1:5001").replace(/\/+$/, "");
  const gatewayUrl = (process.env.IPFS_GATEWAY_URL || "http://127.0.0.1:8080/ipfs").replace(/\/+$/, "");

  const ipfs = new IpfsService({
    mode: "kubo",
    apiUrl,
    gatewayUrl
  });

  console.log("=== CrowdFund dApp — Real IPFS Kubo Live Integration Check ===");
  console.log(`Kubo API:     ${apiUrl}`);
  console.log(`Kubo Gateway: ${gatewayUrl}`);

  // 1. Live connectivity & Kubo node identity
  const connectivity = await ipfs.checkConnectivity();
  if (!connectivity.ok || !connectivity.isRealIpfs) {
    throw new Error(`Kubo connectivity failed: ${connectivity.details}`);
  }
  console.log(`[PASS] Connectivity: ${connectivity.details}`);

  const idResp = await fetch(`${apiUrl}/api/v0/id`, { method: "POST" });
  if (!idResp.ok) {
    throw new Error(`Kubo /api/v0/id failed with HTTP ${idResp.status}`);
  }
  const idJson = (await idResp.json()) as { ID?: string; AgentVersion?: string };
  console.log(`[PASS] Kubo Node ID: ${idJson.ID} (${idJson.AgentVersion})`);

  // 2. Upload real campaign metadata via IpfsService (mode=kubo)
  const uploaded = await ipfs.uploadMetadata({
    title: "CrowdFund Live Kubo Integration Campaign",
    description: "Verified real IPFS Kubo v0.43.1 content-addressed metadata upload, pinning, and gateway retrieval.",
    category: "Infrastructure"
  });
  const expectedCid = computeCidV1(serializeMetadata(uploaded.metadata));
  if (uploaded.cid !== expectedCid) {
    throw new Error(`CID mismatch: Kubo returned ${uploaded.cid}, expected ${expectedCid}`);
  }
  console.log(`[PASS] Uploaded & CIDv1 matched: ${uploaded.cid} (${uploaded.sizeBytes} bytes)`);

  // 3. Verify pin exists in Kubo
  const pinResp = await fetch(`${apiUrl}/api/v0/pin/ls?arg=${encodeURIComponent(uploaded.cid)}`, {
    method: "POST"
  });
  if (!pinResp.ok) {
    throw new Error(`Kubo pin verification failed (${pinResp.status})`);
  }
  const pinJson = (await pinResp.json()) as { Keys?: Record<string, { Type?: string }> };
  const pinType = pinJson.Keys?.[uploaded.cid]?.Type || "unknown";
  if (!pinJson.Keys?.[uploaded.cid]) {
    throw new Error(`CID ${uploaded.cid} was not found in Kubo pin list`);
  }
  console.log(`[PASS] Verified Kubo pin: type=${pinType}`);

  // 4. Verify retrieval via Kubo HTTP Gateway
  const fetchedViaGateway = await ipfs.fetchMetadata(uploaded.cid);
  if (fetchedViaGateway.title !== uploaded.metadata.title) {
    throw new Error("Gateway retrieved mismatched metadata title");
  }
  console.log(`[PASS] Fetched via Kubo HTTP Gateway: ${uploaded.gatewayUrl}`);

  // 5. Verify retrieval via Kubo RPC /api/v0/cat directly
  const catResp = await fetch(`${apiUrl}/api/v0/cat?arg=${encodeURIComponent(uploaded.cid)}`, {
    method: "POST"
  });
  if (!catResp.ok) {
    throw new Error(`Kubo /api/v0/cat failed (${catResp.status})`);
  }
  const catRaw = await catResp.text();
  if (computeCidV1(catRaw) !== uploaded.cid) {
    throw new Error("Kubo /api/v0/cat content failed CIDv1 integrity check");
  }
  console.log(`[PASS] Fetched via Kubo RPC /api/v0/cat and verified SHA-256 CIDv1 integrity`);

  const summary = {
    verifiedAt: new Date().toISOString(),
    ipfsMode: "kubo",
    isRealIpfs: true,
    apiUrl,
    gatewayUrl,
    kuboAgentVersion: idJson.AgentVersion || "unknown",
    kuboPeerId: idJson.ID || "unknown",
    connectivity: connectivity.details,
    cid: uploaded.cid,
    pinType,
    sizeBytes: uploaded.sizeBytes,
    gatewayFetchVerified: true,
    rpcCatFetchVerified: true,
    cidv1IntegrityVerified: true,
    metadata: fetchedViaGateway
  };

  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(JSON_OUT, JSON.stringify(summary, null, 2) + "\n", "utf8");

  const reportLines = [
    "=== CrowdFund dApp — Real IPFS Kubo Live Integration Evidence ===",
    `Verified At:       ${summary.verifiedAt}`,
    `IPFS Mode:         ${summary.ipfsMode} (isRealIpfs=${summary.isRealIpfs})`,
    `Kubo Agent:        ${summary.kuboAgentVersion}`,
    `Kubo Peer ID:      ${summary.kuboPeerId}`,
    `Kubo API URL:      ${summary.apiUrl}`,
    `Kubo Gateway URL:  ${summary.gatewayUrl}`,
    `Uploaded CIDv1:    ${summary.cid}`,
    `Pin Status:        pinned (${summary.pinType})`,
    `Payload Size:      ${summary.sizeBytes} bytes`,
    `Gateway Fetch:     PASS (${summary.gatewayUrl}/${summary.cid})`,
    `RPC /api/v0/cat:   PASS (SHA-256 CIDv1 match)`,
    `Overall Status:    PASSED`
  ];
  fs.writeFileSync(TXT_OUT, reportLines.join("\n") + "\n", "utf8");

  console.log(`\nSaved live Kubo integration evidence:`);
  console.log(`  - ${JSON_OUT}`);
  console.log(`  - ${TXT_OUT}`);
  console.log("=== Real IPFS Kubo Live Integration PASSED ===");
}

main().catch((err) => {
  console.error("[FAIL] Kubo integration check failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});

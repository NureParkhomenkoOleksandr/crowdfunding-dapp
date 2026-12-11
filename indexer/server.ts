import * as http from "node:http";
import * as path from "node:path";
import * as dotenv from "dotenv";
import { EventIndexer, EventFilter, loadDeploymentsFile } from "./eventIndexer";
import {
  CampaignMetadataInput,
  IpfsIntegrityError,
  IpfsNotFoundError,
  IpfsService,
  IpfsValidationError
} from "../ipfs/ipfsService";

dotenv.config();

const MAX_BODY_BYTES = 256 * 1024; // 256 KB

export interface IndexerServerOptions {
  indexer: EventIndexer;
  ipfsService: IpfsService;
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body, "utf8")
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new IpfsValidationError("Request payload exceeds 256 KB limit"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        reject(new IpfsValidationError("Request body is empty"));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new IpfsValidationError("Request body must be valid JSON"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

export function createIndexerServer(options: IndexerServerOptions): http.Server {
  const { indexer, ipfsService } = options;

  return http.createServer(async (req, res) => {
    try {
      const method = (req.method || "GET").toUpperCase();
      if (method === "OPTIONS") {
        setCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      const host = req.headers.host || "127.0.0.1";
      const parsedUrl = new URL(req.url || "/", `http://${host}`);
      const pathname = parsedUrl.pathname;

      if (method === "GET" && pathname === "/health") {
        const status = indexer.getStatus();
        const ipfsGatewayUrl = ipfsService.getGatewayBaseUrl();
        sendJson(res, 200, {
          status: "ok",
          network: status.network,
          chainId: status.chainId,
          lastSyncedBlock: status.lastSyncedBlock,
          indexedEventsCount: status.indexedEventsCount,
          ipfsMode: ipfsService.getMode(),
          ipfsIsReal: ipfsService.isRealIpfs(),
          ...(ipfsGatewayUrl ? { ipfsGatewayUrl } : {})
        });
        return;
      }

      if (method === "GET" && pathname === "/api/events") {
        try {
          await indexer.syncOnce();
        } catch (syncErr) {
          const message = syncErr instanceof Error ? syncErr.message : String(syncErr);
          console.warn(`[indexer] Live sync warning during /api/events: ${message}`);
        }

        const limitRaw = parsedUrl.searchParams.get("limit");
        const parsedLimit = limitRaw !== null && limitRaw !== "" ? Number(limitRaw) : undefined;

        const filter: EventFilter = {
          campaignId: parsedUrl.searchParams.get("campaignId") || undefined,
          eventName: parsedUrl.searchParams.get("eventName") || undefined,
          actor: parsedUrl.searchParams.get("actor") || undefined,
          contractName: parsedUrl.searchParams.get("contractName") || undefined,
          limit:
            parsedLimit !== undefined && Number.isFinite(parsedLimit) && parsedLimit > 0
              ? parsedLimit
              : undefined
        };

        const events = indexer.getEvents(filter);
        const status = indexer.getStatus();

        sendJson(res, 200, {
          network: status.network,
          chainId: status.chainId,
          lastSyncedBlock: status.lastSyncedBlock,
          count: events.length,
          totalIndexed: status.indexedEventsCount,
          events
        });
        return;
      }

      if (method === "POST" && pathname === "/api/ipfs") {
        const body = (await readJsonBody(req)) as CampaignMetadataInput;
        const uploaded = await ipfsService.uploadMetadata(body);
        sendJson(res, 201, {
          cid: uploaded.cid,
          gatewayUrl: uploaded.gatewayUrl,
          mode: uploaded.mode,
          metadata: uploaded.metadata
        });
        return;
      }

      if (method === "GET" && pathname.startsWith("/ipfs/")) {
        const cid = decodeURIComponent(pathname.slice("/ipfs/".length)).replace(/\/+$/, "");
        if (!cid) {
          sendJson(res, 400, { error: "Missing IPFS CID in path" });
          return;
        }
        const metadata = await ipfsService.fetchMetadata(cid);
        sendJson(res, 200, metadata);
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (err instanceof IpfsValidationError) {
        sendJson(res, 400, { error: err.message });
        return;
      }
      if (err instanceof IpfsNotFoundError) {
        sendJson(res, 404, { error: err.message });
        return;
      }
      if (err instanceof IpfsIntegrityError) {
        sendJson(res, 500, { error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  });
}

async function main(): Promise<void> {
  const port = Number(process.env.INDEXER_PORT || "4000");
  const pollIntervalMs = Number(process.env.INDEXER_POLL_INTERVAL_MS || "2000");
  const deploymentsFile = path.resolve(
    process.env.DEPLOYMENTS_FILE || path.join(process.cwd(), "deployments", "localhost.json")
  );
  const stateFilePath = process.env.INDEXER_STATE_FILE
    ? path.resolve(process.env.INDEXER_STATE_FILE)
    : path.resolve(process.cwd(), ".indexer-state.json");

  const deployments = loadDeploymentsFile(deploymentsFile);
  const rpcUrl =
    process.env.INDEXER_RPC_URL ||
    (deployments.chainId === 11155111
      ? process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com"
      : process.env.LOCAL_RPC_URL || "http://127.0.0.1:8545");

  const indexer = EventIndexer.fromDeploymentsFile(deploymentsFile, rpcUrl, {
    stateFilePath
  });
  const ipfsService = new IpfsService();

  try {
    const initialSync = await indexer.syncOnce();
    console.log(
      `[indexer] Initial sync complete: blocks ${initialSync.fromBlock}..${initialSync.toBlock}, ` +
        `newlyIndexed=${initialSync.newlyIndexed}, total=${initialSync.totalIndexed}`
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[indexer] Initial sync skipped (RPC unavailable): ${message}`);
  }

  indexer.startPolling(pollIntervalMs, (err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[indexer] Polling sync error: ${message}`);
  });

  const server = createIndexerServer({ indexer, ipfsService });
  server.listen(port, "127.0.0.1", () => {
    console.log(
      `[indexer] Listening on http://127.0.0.1:${port} ` +
        `(network=${deployments.network}, chainId=${deployments.chainId}, ` +
        `ipfsMode=${ipfsService.getMode()}, ipfsIsReal=${ipfsService.isRealIpfs()})`
    );
  });

  const shutdown = (signal: string): void => {
    console.log(`[indexer] Received ${signal}, shutting down...`);
    indexer.stopPolling();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

if (require.main === module) {
  main().catch((err) => {
    console.error("[indexer] Fatal startup error:", err);
    process.exit(1);
  });
}

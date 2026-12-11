import { INDEXER_URL } from "./config.js";

const metadataCache = new Map();

/**
 * Checks Event Indexer & IPFS Gateway health endpoint.
 */
export async function fetchIndexerHealth() {
  const response = await fetch(`${INDEXER_URL}/health`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Індексатор недоступний (HTTP ${response.status})`);
  }
  return response.json();
}

/**
 * Queries indexed contract events from the Event Indexer HTTP API.
 *
 * @param {object} filters
 * @param {string|number} [filters.campaignId]
 * @param {string} [filters.eventName]
 * @param {string} [filters.actor]
 * @param {number} [filters.limit=50]
 */
export async function fetchIndexedEvents(filters = {}) {
  const params = new URLSearchParams();
  if (filters.campaignId !== undefined && filters.campaignId !== "") {
    params.set("campaignId", String(filters.campaignId).trim());
  }
  if (filters.eventName) {
    params.set("eventName", String(filters.eventName).trim());
  }
  if (filters.actor) {
    params.set("actor", String(filters.actor).trim());
  }
  params.set("limit", String(filters.limit || 50));

  const response = await fetch(`${INDEXER_URL}/api/events?${params.toString()}`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `Помилка завантаження історії подій (HTTP ${response.status}). Перевірте, чи запущено індексатор.`
    );
  }

  return response.json();
}

/**
 * Uploads metadata JSON to IPFS via the local IPFS Gateway / Indexer API.
 *
 * @param {{ title: string, description: string, category: string }} payload
 * @returns {Promise<{ cid: string, gatewayUrl: string, mode: string, metadata: object }>}
 */
export async function uploadMetadataToIpfs(payload) {
  const response = await fetch(`${INDEXER_URL}/api/ipfs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: String(payload.title || "").trim(),
      description: String(payload.description || "").trim(),
      category: String(payload.category || "Загальне").trim(),
    }),
  });

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok || !body?.cid) {
    const serverErr = body?.error || `HTTP ${response.status}`;
    throw new Error(
      `Не вдалося завантажити метадані в IPFS (${serverErr}). Переконайтеся, що запущено сервіс індексатора (npm run indexer).`
    );
  }

  if (body.metadata) {
    metadataCache.set(body.cid, body.metadata);
  }
  return body;
}

/**
 * Resolves IPFS metadata JSON by CID with in-memory caching.
 *
 * @param {string} cid
 * @returns {Promise<object | null>}
 */
export async function fetchIpfsMetadata(cid) {
  if (!cid || typeof cid !== "string") return null;
  const cleanCid = cid.trim();
  if (!cleanCid) return null;

  if (metadataCache.has(cleanCid)) {
    return metadataCache.get(cleanCid);
  }

  try {
    const response = await fetch(
      `${INDEXER_URL}/ipfs/${encodeURIComponent(cleanCid)}`,
      { cache: "force-cache" }
    );
    if (!response.ok) {
      return null;
    }
    const data = await response.json();
    metadataCache.set(cleanCid, data);
    return data;
  } catch {
    return null;
  }
}

/**
 * Returns a direct gateway URL for opening raw IPFS metadata JSON in a browser tab.
 */
export function getIpfsGatewayUrl(cid) {
  return `${INDEXER_URL}/ipfs/${encodeURIComponent(String(cid || "").trim())}`;
}

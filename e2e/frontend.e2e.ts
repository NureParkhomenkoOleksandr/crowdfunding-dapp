import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ChildProcess, execFileSync, spawn } from "node:child_process";
import { chromium, Browser, BrowserContext, ConsoleMessage, Locator, Page } from "playwright-core";
import { ethers } from "ethers";

// ============================================================================
// Constants & Configuration
// ============================================================================

const ROOT_DIR = path.resolve(__dirname, "..");
const SCREENSHOTS_DIR = path.join(ROOT_DIR, "evidence", "screenshots");
const E2E_RESULTS_DIR = path.join(ROOT_DIR, "evidence", "e2e");
const JSON_REPORT_PATH = path.join(E2E_RESULTS_DIR, "playwright-e2e-results.json");
const TXT_REPORT_PATH = path.join(E2E_RESULTS_DIR, "playwright-e2e-results.txt");

const HARDHAT_PORT = Number(process.env.E2E_HARDHAT_PORT || 8545);
const INDEXER_PORT = Number(process.env.E2E_INDEXER_PORT || 4000);
const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT || 5173);
const HARDHAT_RPC_URL = `http://127.0.0.1:${HARDHAT_PORT}`;
const INDEXER_URL = `http://127.0.0.1:${INDEXER_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;
const WRITE_EVIDENCE_ARTIFACTS = process.env.E2E_WRITE_EVIDENCE !== "false";
const EXPECTED_CHAIN_ID_HEX = "0x7a69"; // 31337
const SEPOLIA_CHAIN_ID_HEX = "0xaa36a7"; // 11155111

/**
 * Standard Hardhat local deterministic accounts (mnemonic:
 * "test test test test test test test test test test test junk").
 * Used strictly on localhost (chainId 31337).
 */
interface TestAccountSpec {
  index: number;
  label: string;
  privateKey: string;
  address: string;
}

const HARDHAT_ACCOUNTS: readonly TestAccountSpec[] = [
  {
    index: 0,
    label: "Admin #0 (Deployer / Pauser)",
    privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
  },
  {
    index: 1,
    label: "Creator #1",
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
  },
  {
    index: 2,
    label: "Backer #1",
    privateKey: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
  },
  {
    index: 3,
    label: "Backer #2",
    privateKey: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906"
  }
];

interface ScenarioResult {
  id: string;
  name: string;
  status: "passed" | "failed";
  durationMs: number;
  details: string;
  screenshot?: string;
  error?: string;
}

interface E2EJsonReport {
  suite: string;
  executedAt: string;
  durationMs: number;
  browserExecutable: string;
  viewport: { width: number; height: number };
  walletBridge: {
    type: string;
    note: string;
    rpcUrl: string;
    accounts: Array<{ index: number; label: string; address: string }>;
  };
  summary: {
    total: number;
    passed: number;
    failed: number;
    pageErrors: number;
    consoleErrors: number;
    overallStatus: "PASSED" | "FAILED";
  };
  scenarios: ScenarioResult[];
  pageErrors: string[];
  consoleErrors: string[];
}

interface RpcBridgeSuccess {
  ok: true;
  result: unknown;
  emit?: {
    event: string;
    payload: unknown;
  };
}

interface RpcBridgeFailure {
  ok: false;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

type RpcBridgeResponse = RpcBridgeSuccess | RpcBridgeFailure;

interface ManagedProcess {
  name: string;
  child: ChildProcess;
  logs: string[];
  exitCode: number | null;
}

// ============================================================================
// Assertion & Formatting Helpers
// ============================================================================

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function normalizeWhitespace(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveBrowserExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not locate Chrome or Edge executable. Checked: ${candidates.join(", ")}. ` +
      `Set CHROME_PATH environment variable to a valid Chromium-based browser path.`
  );
}

// ============================================================================
// Child Process Management (Windows-Safe Tree Teardown)
// ============================================================================

function spawnManagedProcess(
  name: string,
  command: string,
  args: string[],
  envOverrides: Record<string, string> = {}
): ManagedProcess {
  const isWin = process.platform === "win32";
  const resolvedCommand =
    isWin && (command === "npx" || command === "npm") ? `${command}.cmd` : command;

  const child = spawn(resolvedCommand, args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...envOverrides },
    stdio: ["ignore", "pipe", "pipe"],
    shell: isWin,
    windowsHide: true
  });

  const managed: ManagedProcess = {
    name,
    child,
    logs: [],
    exitCode: null
  };

  const pushLog = (stream: string, chunk: Buffer): void => {
    const text = chunk.toString("utf8");
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) {
        managed.logs.push(`[${stream}] ${line}`);
        if (managed.logs.length > 200) {
          managed.logs.shift();
        }
      }
    }
  };

  child.stdout?.on("data", (chunk: Buffer) => pushLog("stdout", chunk));
  child.stderr?.on("data", (chunk: Buffer) => pushLog("stderr", chunk));
  child.on("exit", (code) => {
    managed.exitCode = code ?? 0;
  });

  return managed;
}

function killProcessTree(proc: ManagedProcess): void {
  const pid = proc.child.pid;
  if (!pid || proc.exitCode !== null) {
    return;
  }

  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true
      });
    } else {
      proc.child.kill("SIGTERM");
    }
  } catch {
    try {
      proc.child.kill("SIGKILL");
    } catch {
      // Already terminated
    }
  }
}

async function runCommandToCompletion(
  name: string,
  command: string,
  args: string[],
  envOverrides: Record<string, string> = {}
): Promise<string> {
  const proc = spawnManagedProcess(name, command, args, envOverrides);
  const exitCode = await new Promise<number>((resolve, reject) => {
    proc.child.on("error", reject);
    proc.child.on("close", (code) => resolve(code ?? 1));
  });

  const output = proc.logs.join("\n");
  if (exitCode !== 0) {
    throw new Error(`${name} failed with exit code ${exitCode}:\n${output}`);
  }
  return output;
}

async function waitForCondition(
  label: string,
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  proc?: ManagedProcess
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";

  while (Date.now() < deadline) {
    if (proc && proc.exitCode !== null) {
      throw new Error(
        `Process '${proc.name}' exited early (code=${proc.exitCode}) while waiting for ${label}.\n` +
          `Logs:\n${proc.logs.slice(-40).join("\n")}`
      );
    }

    try {
      if (await predicate()) {
        return;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await sleep(300);
  }

  const extra = proc ? `\nRecent ${proc.name} logs:\n${proc.logs.slice(-40).join("\n")}` : "";
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}. Last error: ${lastError}${extra}`);
}

// ============================================================================
// Raw JSON-RPC Helper (Direct to Live Hardhat Node)
// ============================================================================

let rpcIdCounter = 1;

interface JsonRpcRawResponse {
  jsonrpc: string;
  id: number;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

async function rawHardhatRpc(method: string, params: unknown[] = []): Promise<JsonRpcRawResponse> {
  const response = await fetch(HARDHAT_RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: rpcIdCounter++,
      method,
      params
    })
  });

  if (!response.ok) {
    throw new Error(`Hardhat RPC HTTP ${response.status} for ${method}`);
  }

  return (await response.json()) as JsonRpcRawResponse;
}

async function hardhatRpcOrThrow(method: string, params: unknown[] = []): Promise<unknown> {
  const payload = await rawHardhatRpc(method, params);
  if (payload.error) {
    throw new Error(`RPC ${method} failed (${payload.error.code}): ${payload.error.message}`);
  }
  return payload.result;
}

function extractRevertHex(err: unknown, depth = 0): string | undefined {
  if (!err || depth > 6) return undefined;
  if (typeof err === "string" && /^0x[0-9a-fA-F]{8,}$/.test(err)) {
    return err;
  }
  if (typeof err !== "object") return undefined;

  const obj = err as Record<string, unknown>;
  for (const key of ["data", "error", "info", "cause", "revert"]) {
    const val = obj[key];
    if (typeof val === "string" && /^0x[0-9a-fA-F]{8,}$/.test(val)) {
      return val;
    }
    if (val && typeof val === "object") {
      const nested = extractRevertHex(val, depth + 1);
      if (nested) return nested;
    }
  }
  return undefined;
}

// ============================================================================
// REAL EIP-1193 Test Wallet Bridge (Node Controller + In-Page Provider)
// ============================================================================

class RealEip1193WalletBridge {
  private readonly provider: ethers.JsonRpcProvider;
  private readonly wallets: ethers.Wallet[];
  private activeAccountIndex = 0;
  private isAuthorized = false;
  private currentChainIdHex = EXPECTED_CHAIN_ID_HEX;

  constructor(rpcUrl: string) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
    this.wallets = HARDHAT_ACCOUNTS.map((spec) => new ethers.Wallet(spec.privateKey, this.provider));
  }

  public getProvider(): ethers.JsonRpcProvider {
    return this.provider;
  }

  public getCurrentChainIdHex(): string {
    return this.currentChainIdHex;
  }

  public getActiveAddress(): string {
    return this.wallets[this.activeAccountIndex].address;
  }

  public async verifyAgainstLiveNode(): Promise<void> {
    const nodeAccounts = (await hardhatRpcOrThrow("eth_accounts", [])) as string[];
    assert(
      Array.isArray(nodeAccounts) && nodeAccounts.length >= HARDHAT_ACCOUNTS.length,
      `Hardhat node returned fewer than ${HARDHAT_ACCOUNTS.length} accounts`
    );

    for (const spec of HARDHAT_ACCOUNTS) {
      assert(
        nodeAccounts[spec.index].toLowerCase() === spec.address.toLowerCase(),
        `Account #${spec.index} mismatch: expected ${spec.address}, node has ${nodeAccounts[spec.index]}`
      );
    }
  }

  public async handleRpcRequest(method: string, params: unknown[] = []): Promise<RpcBridgeResponse> {
    try {
      // Internal test-harness controls exposed via window.__e2eSwitchAccount / window.__e2eSetChainId
      if (method === "__e2e_switchAccount") {
        const nextIndex = Number(params[0]);
        if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex >= this.wallets.length) {
          return {
            ok: false,
            error: { code: -32602, message: `Invalid test account index: ${String(params[0])}` }
          };
        }
        this.activeAccountIndex = nextIndex;
        const nextAddress = this.getActiveAddress();
        return {
          ok: true,
          result: nextAddress,
          emit: this.isAuthorized
            ? { event: "accountsChanged", payload: [nextAddress] }
            : undefined
        };
      }

      if (method === "__e2e_setChainId") {
        const rawChain = String(params[0] || "").trim().toLowerCase();
        if (!/^0x[0-9a-f]+$/.test(rawChain)) {
          return {
            ok: false,
            error: { code: -32602, message: `Invalid hex chainId: ${rawChain}` }
          };
        }
        this.currentChainIdHex = rawChain;
        return {
          ok: true,
          result: rawChain,
          emit: { event: "chainChanged", payload: rawChain }
        };
      }

      // Standard EIP-1193 wallet methods
      if (method === "eth_accounts") {
        return {
          ok: true,
          result: this.isAuthorized ? [this.getActiveAddress()] : []
        };
      }

      if (method === "eth_requestAccounts") {
        this.isAuthorized = true;
        return {
          ok: true,
          result: [this.getActiveAddress()]
        };
      }

      if (method === "eth_chainId") {
        return {
          ok: true,
          result: this.currentChainIdHex
        };
      }

      if (method === "net_version") {
        return {
          ok: true,
          result: String(parseInt(this.currentChainIdHex, 16))
        };
      }

      if (method === "wallet_switchEthereumChain") {
        const firstParam = (params[0] || {}) as { chainId?: string };
        const target = String(firstParam.chainId || "").trim().toLowerCase();
        if (!/^0x[0-9a-f]+$/.test(target)) {
          return {
            ok: false,
            error: { code: -32602, message: "Missing or invalid chainId parameter" }
          };
        }
        this.currentChainIdHex = target;
        return {
          ok: true,
          result: null,
          emit: { event: "chainChanged", payload: target }
        };
      }

      if (method === "wallet_addEthereumChain") {
        const firstParam = (params[0] || {}) as { chainId?: string };
        if (firstParam.chainId && /^0x[0-9a-f]+$/i.test(firstParam.chainId)) {
          const target = firstParam.chainId.toLowerCase();
          this.currentChainIdHex = target;
          return {
            ok: true,
            result: null,
            emit: { event: "chainChanged", payload: target }
          };
        }
        return { ok: true, result: null };
      }

      if (method === "eth_sendTransaction") {
        if (!this.isAuthorized) {
          return {
            ok: false,
            error: { code: 4100, message: "Wallet not authorized" }
          };
        }

        const txParam = (params[0] || {}) as {
          from?: string;
          to?: string;
          data?: string;
          value?: string;
          gas?: string;
        };

        const activeWallet = this.wallets[this.activeAccountIndex];
        if (
          txParam.from &&
          txParam.from.toLowerCase() !== activeWallet.address.toLowerCase()
        ) {
          return {
            ok: false,
            error: {
              code: -32602,
              message: `Requested sender ${txParam.from} does not match active account ${activeWallet.address}`
            }
          };
        }

        const nonceResp = await rawHardhatRpc("eth_getTransactionCount", [
          activeWallet.address,
          "pending"
        ]);
        const pendingNonce = Number(BigInt(String(nonceResp.result ?? "0x0")));

        const txRequest: ethers.TransactionRequest = {
          to: txParam.to,
          data: txParam.data,
          value: txParam.value ? BigInt(txParam.value) : undefined,
          gasLimit: txParam.gas ? BigInt(txParam.gas) : undefined,
          nonce: pendingNonce
        };

        const sentTx = await activeWallet.sendTransaction(txRequest);
        return {
          ok: true,
          result: sentTx.hash
        };
      }

      // Forward all read / gas estimation / log / block / receipt JSON-RPC methods directly to live Hardhat node
      const forwarded = await rawHardhatRpc(method, params);
      if (forwarded.error) {
        const revertHex = extractRevertHex(forwarded.error);
        return {
          ok: false,
          error: {
            code: forwarded.error.code ?? -32603,
            message: forwarded.error.message || `RPC error in ${method}`,
            data: revertHex ?? forwarded.error.data
          }
        };
      }

      return {
        ok: true,
        result: forwarded.result
      };
    } catch (err) {
      const e = err as {
        code?: number | string;
        shortMessage?: string;
        message?: string;
        data?: unknown;
      };
      const numericCode = typeof e.code === "number" ? e.code : -32603;
      const revertHex = extractRevertHex(err);
      if (method === "eth_sendTransaction") {
        console.warn(`[e2e-rpc] eth_sendTransaction error: ${e.shortMessage || e.message || String(err)}`);
      }
      return {
        ok: false,
        error: {
          code: numericCode,
          message: e.shortMessage || e.message || String(err),
          data: revertHex ?? e.data
        }
      };
    }
  }
}

async function installEip1193BridgeOnPage(
  page: Page,
  bridge: RealEip1193WalletBridge
): Promise<void> {
  await page.exposeFunction(
    "__e2eRpcRequest",
    async (method: string, params: unknown[] = []): Promise<RpcBridgeResponse> => {
      return bridge.handleRpcRequest(method, params);
    }
  );

  await page.addInitScript({
    content: `
      (function () {
        // Guard for tsx/esbuild keepNames helper in browser-evaluated callbacks
        if (typeof window.__name !== "function") {
          window.__name = function (fn) { return fn; };
        }

        const listeners = new Map();

        function emitEvent(event, payload) {
          const set = listeners.get(event);
          if (!set) return;
          for (const fn of Array.from(set)) {
            try {
              fn(payload);
            } catch (err) {
              console.error("[e2e-eip1193] Event listener error:", err);
            }
          }
        }

        async function dispatch(method, params) {
          const resp = await window.__e2eRpcRequest(method, Array.isArray(params) ? params : []);
          if (!resp.ok) {
            const err = new Error((resp.error && resp.error.message) || "EIP-1193 RPC request failed");
            err.code = (resp.error && resp.error.code !== undefined) ? resp.error.code : -32603;
            if (resp.error && resp.error.data !== undefined) {
              err.data = resp.error.data;
            }
            throw err;
          }
          if (resp.emit) {
            emitEvent(resp.emit.event, resp.emit.payload);
          }
          return resp.result;
        }

        window.ethereum = {
          isMetaMask: true,
          request: async function (args) {
            return dispatch(args.method, Array.isArray(args.params) ? args.params : []);
          },
          on: function (event, listener) {
            let set = listeners.get(event);
            if (!set) {
              set = new Set();
              listeners.set(event, set);
            }
            set.add(listener);
          },
          removeListener: function (event, listener) {
            const set = listeners.get(event);
            if (set) set.delete(listener);
          },
          off: function (event, listener) {
            const set = listeners.get(event);
            if (set) set.delete(listener);
          }
        };

        window.__e2eSwitchAccount = async function (index) {
          const addr = await dispatch("__e2e_switchAccount", [index]);
          return String(addr);
        };

        window.__e2eSetChainId = async function (chainIdHex) {
          const chain = await dispatch("__e2e_setChainId", [chainIdHex]);
          return String(chain);
        };
      })();
    `
  });
}

// ============================================================================
// UI Interaction Helpers
// ============================================================================

function campaignCardLocator(page: Page, campaignId: number): Locator {
  return page.locator("#campaignsGrid article.campaign-card").filter({
    has: page.locator(".campaign-id", { hasText: new RegExp(`^#${campaignId}$`) })
  });
}

async function dismissTxBannerIfVisible(page: Page): Promise<void> {
  const isVisible = await page
    .locator("#txBanner")
    .evaluate((el) => !el.classList.contains("hidden"));
  if (isVisible) {
    await page.click("#txBannerCloseBtn");
    await page.waitForFunction(() => {
      const el = document.getElementById("txBanner");
      return Boolean(el && el.classList.contains("hidden"));
    });
  }
}

async function waitForTxConfirmed(page: Page, timeoutMs = 30_000): Promise<string> {
  await page.waitForFunction(
    () => {
      const el = document.getElementById("txBanner");
      if (!el || el.classList.contains("hidden")) return false;
      if (el.classList.contains("banner-danger")) {
        const msg = document.getElementById("txBannerMessage")?.textContent || "Unknown tx error";
        throw new Error(`Expected confirmed transaction, but got UI error banner: ${msg}`);
      }
      return el.classList.contains("banner-success");
    },
    undefined,
    { timeout: timeoutMs }
  );

  const message = normalizeWhitespace(await page.locator("#txBannerMessage").textContent());
  return message;
}

async function waitForTxError(page: Page, timeoutMs = 30_000): Promise<string> {
  await page.waitForFunction(
    () => {
      const el = document.getElementById("txBanner");
      if (!el || el.classList.contains("hidden")) return false;
      if (el.classList.contains("banner-success")) {
        const msg = document.getElementById("txBannerMessage")?.textContent || "";
        throw new Error(`Expected transaction error, but got confirmed banner: ${msg}`);
      }
      return el.classList.contains("banner-danger");
    },
    undefined,
    { timeout: timeoutMs }
  );

  return normalizeWhitespace(await page.locator("#txBannerMessage").textContent());
}

async function switchAccountInPage(page: Page, accountIndex: number): Promise<void> {
  const expectedShort = shortAddress(HARDHAT_ACCOUNTS[accountIndex].address);
  await page.evaluate(async (idx: number) => {
    const win = window as unknown as { __e2eSwitchAccount: (i: number) => Promise<string> };
    await win.__e2eSwitchAccount(idx);
  }, accountIndex);

  await page.waitForFunction(
    (shortAddr: string) => {
      const chip = document.getElementById("walletAddressShort");
      return chip?.textContent?.trim() === shortAddr;
    },
    expectedShort,
    { timeout: 15_000 }
  );
  // Allow refreshAllOnChainData triggered by accountsChanged to finish updating roles & cards
  await sleep(400);
}

async function switchTabAndWait(page: Page, tabName: string): Promise<void> {
  await page.click(`button.tab-btn[data-tab="${tabName}"]`);
  await page.waitForSelector(`#panel-${tabName}.active`, { state: "visible", timeout: 10_000 });
}

async function captureScreenshot(page: Page, filename: string): Promise<string> {
  if (!WRITE_EVIDENCE_ARTIFACTS) {
    return `(skipped: ${filename})`;
  }
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const absPath = path.join(SCREENSHOTS_DIR, filename);
  await sleep(250);
  await page.screenshot({ path: absPath, fullPage: true });
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, "/");
}

// ============================================================================
// Report Writers
// ============================================================================

function writeReports(report: E2EJsonReport): void {
  fs.mkdirSync(E2E_RESULTS_DIR, { recursive: true });
  fs.writeFileSync(JSON_REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");

  const lines: string[] = [
    "============================================================================",
    "CrowdFund dApp — Playwright Real Browser E2E Test Report",
    "============================================================================",
    `Executed At:        ${report.executedAt}`,
    `Duration:           ${(report.durationMs / 1000).toFixed(2)}s`,
    `Browser Executable: ${report.browserExecutable}`,
    `Viewport:           ${report.viewport.width}x${report.viewport.height}`,
    `Wallet Bridge:      ${report.walletBridge.type}`,
    `Note:               ${report.walletBridge.note}`,
    `Overall Status:     ${report.summary.overallStatus} (${report.summary.passed}/${report.summary.total} passed)`,
    `Page Errors:        ${report.summary.pageErrors}`,
    `Console Errors:     ${report.summary.consoleErrors}`,
    "",
    "Test Accounts (Real Hardhat Localhost Node, chainId 31337):",
    ...report.walletBridge.accounts.map((a) => `  #${a.index} ${a.label}: ${a.address}`),
    "",
    "Scenario Results:",
    "----------------------------------------------------------------------------"
  ];

  for (const s of report.scenarios) {
    const tag = s.status === "passed" ? "[PASS]" : "[FAIL]";
    lines.push(`${tag} ${s.id} — ${s.name} (${s.durationMs} ms)`);
    lines.push(`       Details: ${s.details}`);
    if (s.screenshot) {
      lines.push(`       Screenshot: ${s.screenshot}`);
    }
    if (s.error) {
      lines.push(`       Error: ${s.error}`);
    }
  }

  if (report.pageErrors.length > 0) {
    lines.push("", "Uncaught Page Errors:");
    for (const err of report.pageErrors) {
      lines.push(`  - ${err}`);
    }
  }

  if (report.consoleErrors.length > 0) {
    lines.push("", "Unexpected Browser Console Errors:");
    for (const err of report.consoleErrors) {
      lines.push(`  - ${err}`);
    }
  }

  lines.push("============================================================================");
  fs.writeFileSync(TXT_REPORT_PATH, lines.join("\n") + "\n", "utf8");
}

// ============================================================================
// Main E2E Test Harness
// ============================================================================

async function main(): Promise<void> {
  const suiteStart = Date.now();
  const browserExecutable = resolveBrowserExecutable();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "crowdfund-e2e-"));
  const tempIndexerState = path.join(tempDir, "indexer-state.json");
  const tempIpfsStore = path.join(tempDir, "ipfs-store");
  const frontendDeploymentsPath = path.join(ROOT_DIR, "frontend", "public", "deployments.json");
  const originalFrontendDeployments = fs.existsSync(frontendDeploymentsPath)
    ? fs.readFileSync(frontendDeploymentsPath, "utf8")
    : null;

  const managedProcesses: ManagedProcess[] = [];
  const scenarios: ScenarioResult[] = [];
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;

  const cleanup = async (): Promise<void> => {
    try {
      await context?.close();
    } catch {
      // Ignore close error
    }
    try {
      await browser?.close();
    } catch {
      // Ignore close error
    }
    for (const proc of [...managedProcesses].reverse()) {
      killProcessTree(proc);
    }
    if (originalFrontendDeployments !== null && !WRITE_EVIDENCE_ARTIFACTS) {
      try {
        fs.writeFileSync(frontendDeploymentsPath, originalFrontendDeployments, "utf8");
      } catch {
        // Ignore restore error
      }
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup error
    }
  };

  const onSignal = (signal: string): void => {
    console.error(`[e2e] Received ${signal}, cleaning up spawned processes...`);
    for (const proc of [...managedProcesses].reverse()) {
      killProcessTree(proc);
    }
    process.exit(1);
  };

  process.once("SIGINT", () => onSignal("SIGINT"));
  process.once("SIGTERM", () => onSignal("SIGTERM"));

  const runScenario = async (
    id: string,
    name: string,
    fn: () => Promise<{ details: string; screenshot?: string }>
  ): Promise<void> => {
    const start = Date.now();
    console.log(`\n[e2e] Running ${id} — ${name}...`);
    try {
      const outcome = await fn();
      const durationMs = Date.now() - start;
      scenarios.push({
        id,
        name,
        status: "passed",
        durationMs,
        details: outcome.details,
        screenshot: outcome.screenshot
      });
      console.log(`[e2e] PASS ${id} (${durationMs}ms): ${outcome.details}`);
    } catch (err) {
      const durationMs = Date.now() - start;
      const errorMessage = err instanceof Error ? err.message : String(err);
      scenarios.push({
        id,
        name,
        status: "failed",
        durationMs,
        details: "Scenario failed",
        error: errorMessage
      });
      console.error(`[e2e] FAIL ${id} (${durationMs}ms): ${errorMessage}`);
      throw err;
    }
  };

  let fatalError: unknown = null;

  try {
    console.log(`[e2e] Browser executable: ${browserExecutable}`);
    console.log(`[e2e] Isolated temp workspace: ${tempDir}`);

    // ------------------------------------------------------------------------
    // 1. Spawn Live Hardhat Node
    // ------------------------------------------------------------------------
    console.log(`[e2e] Starting real Hardhat node on 127.0.0.1:${HARDHAT_PORT}...`);
    const hardhatProc = spawnManagedProcess("hardhat-node", "npx", [
      "hardhat",
      "node",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(HARDHAT_PORT)
    ]);
    managedProcesses.push(hardhatProc);

    await waitForCondition(
      "Hardhat JSON-RPC (eth_chainId)",
      async () => {
        const res = await rawHardhatRpc("eth_chainId", []);
        return res.result === EXPECTED_CHAIN_ID_HEX;
      },
      45_000,
      hardhatProc
    );
    console.log("[e2e] Hardhat node is ready (chainId=31337).");

    // ------------------------------------------------------------------------
    // 2. Deploy Production Contracts (REGISTER_DEPLOYER_CREATOR=false)
    // ------------------------------------------------------------------------
    console.log("[e2e] Deploying production contracts via scripts/deploy.ts (REGISTER_DEPLOYER_CREATOR=false)...");
    await runCommandToCompletion(
      "deploy-local",
      "npx",
      ["hardhat", "run", "scripts/deploy.ts", "--network", "localhost"],
      { REGISTER_DEPLOYER_CREATOR: "false" }
    );
    console.log("[e2e] Contracts deployed and exported to deployments/localhost.json + frontend/public/deployments.json.");

    // ------------------------------------------------------------------------
    // 3. Spawn Real Event Indexer + IPFS CIDv1 Gateway (Isolated Temp Storage)
    // ------------------------------------------------------------------------
    const e2eIpfsMode = (process.env.IPFS_MODE || "local").toLowerCase();
    const e2eIpfsApiUrl = process.env.IPFS_API_URL || "http://127.0.0.1:5001";
    const e2eIpfsGatewayUrl =
      process.env.IPFS_GATEWAY_URL ||
      (e2eIpfsMode === "kubo" ? "http://127.0.0.1:8080/ipfs" : `${INDEXER_URL}/ipfs`);

    console.log(
      `[e2e] Starting real Event Indexer + IPFS server on 127.0.0.1:${INDEXER_PORT} (IPFS_MODE=${e2eIpfsMode})...`
    );
    const indexerProc = spawnManagedProcess("indexer", "npx", ["tsx", "indexer/server.ts"], {
      INDEXER_PORT: String(INDEXER_PORT),
      INDEXER_POLL_INTERVAL_MS: "500",
      INDEXER_RPC_URL: HARDHAT_RPC_URL,
      INDEXER_STATE_FILE: tempIndexerState,
      IPFS_MODE: e2eIpfsMode,
      IPFS_API_URL: e2eIpfsApiUrl,
      IPFS_GATEWAY_URL: e2eIpfsGatewayUrl,
      IPFS_STORE_DIR: tempIpfsStore,
      DEPLOYMENTS_FILE: path.join(ROOT_DIR, "deployments", "localhost.json")
    });
    managedProcesses.push(indexerProc);

    await waitForCondition(
      "Indexer /health endpoint",
      async () => {
        const res = await fetch(`${INDEXER_URL}/health`, { cache: "no-store" });
        if (!res.ok) return false;
        const body = (await res.json()) as { status?: string };
        return body.status === "ok";
      },
      30_000,
      indexerProc
    );
    console.log("[e2e] Event Indexer & IPFS server is healthy.");

    // ------------------------------------------------------------------------
    // 4. Spawn Real Frontend Vite Dev Server
    // ------------------------------------------------------------------------
    console.log(`[e2e] Starting real Vite frontend server on 127.0.0.1:${FRONTEND_PORT}...`);
    const frontendProc = spawnManagedProcess(
      "frontend-vite",
      "npm",
      ["--prefix", "frontend", "run", "dev", "--", "--port", String(FRONTEND_PORT)],
      {
        VITE_INDEXER_URL: INDEXER_URL,
        VITE_RPC_URL: HARDHAT_RPC_URL
      }
    );
    managedProcesses.push(frontendProc);

    await waitForCondition(
      "Frontend Vite server (GET /)",
      async () => {
        const res = await fetch(`${FRONTEND_URL}/`, { cache: "no-store" });
        return res.status === 200;
      },
      30_000,
      frontendProc
    );
    console.log("[e2e] Frontend Vite server is ready.");

    // ------------------------------------------------------------------------
    // 5. Launch Real Chrome/Edge via playwright-core & Wire EIP-1193 Bridge
    // ------------------------------------------------------------------------
    const walletBridge = new RealEip1193WalletBridge(HARDHAT_RPC_URL);
    await walletBridge.verifyAgainstLiveNode();

    browser = await chromium.launch({
      executablePath: browserExecutable,
      headless: true
    });
    context = await browser.newContext({
      viewport: { width: 1440, height: 1100 },
      locale: "uk-UA"
    });

    const page = await context.newPage();

    page.on("pageerror", (err) => {
      const msg = err.stack || err.message || String(err);
      pageErrors.push(msg);
      console.error(`[e2e][pageerror] ${msg}`);
    });

    page.on("console", (msg: ConsoleMessage) => {
      if (msg.type() === "error") {
        const locUrl = msg.location()?.url || "";
        const text = msg.text();
        // Ignore benign favicon.ico 404 when no favicon file exists in frontend/public
        if (locUrl.endsWith("/favicon.ico") && text.includes("404")) {
          return;
        }
        const entry = `${text}${locUrl ? ` (${locUrl})` : ""}`;
        consoleErrors.push(entry);
        console.error(`[e2e][console.error] ${entry}`);
      }
    });

    await installEip1193BridgeOnPage(page, walletBridge);

    // ========================================================================
    // T01 — Read-Only Load & Wallet Connection
    // ========================================================================
    await runScenario("T01", "Read-Only Load & Wallet Connection", async () => {
      await page.goto(FRONTEND_URL, { waitUntil: "networkidle", timeout: 30_000 });

      await page.waitForFunction(
        () => document.getElementById("statCampaigns")?.textContent?.trim() === "0",
        undefined,
        { timeout: 15_000 }
      );

      const setupErrorHidden = await page
        .locator("#setupErrorBanner")
        .evaluate((el) => el.classList.contains("hidden"));
      assert(setupErrorHidden, "Expected #setupErrorBanner to be hidden on clean load");

      const readOnlyVisible = await page
        .locator("#readOnlyBanner")
        .evaluate((el) => !el.classList.contains("hidden"));
      assert(readOnlyVisible, "Expected #readOnlyBanner to be visible before wallet connection");

      const statCampaigns = normalizeWhitespace(await page.locator("#statCampaigns").textContent());
      const statCreators = normalizeWhitespace(await page.locator("#statCreators").textContent());
      const statRewardRate = normalizeWhitespace(await page.locator("#statRewardRate").textContent());
      const statStatus = normalizeWhitespace(await page.locator("#statContractStatus").textContent());

      assert(statCampaigns === "0", `Expected 0 campaigns initially, got '${statCampaigns}'`);
      assert(statCreators === "0", `Expected 0 creators initially, got '${statCreators}'`);
      assert(statRewardRate.includes("100 CFR"), `Expected '100 CFR' reward rate, got '${statRewardRate}'`);
      assert(statStatus === "Активний", `Expected 'Активний' status, got '${statStatus}'`);

      // Connect MetaMask via #connectWalletBtn
      await page.click("#connectWalletBtn");

      await page.waitForFunction(
        (expectedShort: string) => {
          const chip = document.getElementById("walletConnectedChip");
          const addr = document.getElementById("walletAddressShort");
          const bar = document.getElementById("accountBar");
          return Boolean(
            chip &&
              !chip.classList.contains("hidden") &&
              bar &&
              !bar.classList.contains("hidden") &&
              addr?.textContent?.trim() === expectedShort
          );
        },
        shortAddress(HARDHAT_ACCOUNTS[0].address),
        { timeout: 15_000 }
      );

      const readOnlyHiddenAfter = await page
        .locator("#readOnlyBanner")
        .evaluate((el) => el.classList.contains("hidden"));
      assert(readOnlyHiddenAfter, "Expected #readOnlyBanner to hide after connecting wallet");

      const ethText = normalizeWhitespace(await page.locator("#ethBalance").textContent());
      const roleBadgesText = normalizeWhitespace(await page.locator("#roleBadges").textContent());
      const adminNoticeText = normalizeWhitespace(
        await page.locator("#adminRoleNoticeText").textContent()
      );

      assert(ethText.endsWith("ETH") && parseFloat(ethText) > 9000, `Unexpected Admin ETH balance: '${ethText}'`);
      assert(roleBadgesText.includes("Адміністратор"), `Expected Admin badge in '${roleBadgesText}'`);
      assert(
        adminNoticeText.includes("адміністратора") && adminNoticeText.includes("оператора паузи"),
        `Expected Admin/Pauser confirmation notice, got '${adminNoticeText}'`
      );

      return {
        details: `Read-only mode verified (0 campaigns, 0 creators, 100 CFR); connected Admin ${shortAddress(
          HARDHAT_ACCOUNTS[0].address
        )} (${ethText}), badges: [${roleBadgesText}].`
      };
    });

    // ========================================================================
    // T02 — Wrong-Network Detection & One-Click Switch
    // ========================================================================
    await runScenario("T02", "Wrong-Network Detection & One-Click Switch", async () => {
      await page.evaluate(async (sepoliaHex: string) => {
        const win = window as unknown as { __e2eSetChainId: (hex: string) => Promise<string> };
        await win.__e2eSetChainId(sepoliaHex);
      }, SEPOLIA_CHAIN_ID_HEX);

      await page.waitForFunction(
        () => {
          const banner = document.getElementById("wrongNetworkBanner");
          return Boolean(banner && !banner.classList.contains("hidden"));
        },
        undefined,
        { timeout: 15_000 }
      );

      const wrongNetText = normalizeWhitespace(await page.locator("#wrongNetworkText").textContent());
      assert(
        wrongNetText.includes("Sepolia") && wrongNetText.includes("11155111") && wrongNetText.includes("31337"),
        `Unexpected wrong network text: '${wrongNetText}'`
      );

      const screenshot = await captureScreenshot(page, "01-wrong-network-banner.png");

      await page.click("#switchNetworkBtn");

      await page.waitForFunction(
        () => {
          const banner = document.getElementById("wrongNetworkBanner");
          const badge = document.getElementById("networkBadgeText")?.textContent || "";
          return Boolean(banner && banner.classList.contains("hidden") && badge.includes("Hardhat Local"));
        },
        undefined,
        { timeout: 15_000 }
      );

      assert(
        walletBridge.getCurrentChainIdHex() === EXPECTED_CHAIN_ID_HEX,
        `Expected wallet chainId to switch back to ${EXPECTED_CHAIN_ID_HEX}, got ${walletBridge.getCurrentChainIdHex()}`
      );

      return {
        details: `Detected Sepolia (${SEPOLIA_CHAIN_ID_HEX}), displayed wrong-network alert, and switched back to Hardhat Local (${EXPECTED_CHAIN_ID_HEX}) via #switchNetworkBtn.`,
        screenshot
      };
    });

    // ========================================================================
    // T03 — Admin Registers Creator & Account Switch
    // ========================================================================
    await runScenario("T03", "Admin Registers Creator & Account Switch", async () => {
      const creatorSpec = HARDHAT_ACCOUNTS[1];
      const creatorDisplayName = "Лабораторія сонячної енергетики КПІ";

      await switchTabAndWait(page, "admin");
      await dismissTxBannerIfVisible(page);

      await page.fill("#creatorAddress", creatorSpec.address);
      await page.fill("#creatorName", creatorDisplayName);
      await page.fill(
        "#creatorBio",
        "Команда інженерів, що реалізує освітні та енергетичні відкриті проєкти."
      );
      await page.click("#registerCreatorBtn");

      const confirmedMsg = await waitForTxConfirmed(page);
      await page.waitForFunction(
        (expectedName: string) => {
          const tbody = document.getElementById("creatorsTableBody");
          const btn = document.getElementById("registerCreatorBtn") as HTMLButtonElement | null;
          return Boolean(tbody?.textContent?.includes(expectedName) && btn && !btn.disabled);
        },
        creatorDisplayName,
        { timeout: 15_000 }
      );

      const tableText = normalizeWhitespace(await page.locator("#creatorsTableBody").textContent());
      assert(tableText.includes(creatorDisplayName), `Creator name missing in table: '${tableText}'`);
      assert(
        tableText.includes(shortAddress(creatorSpec.address)),
        `Creator address missing in table: '${tableText}'`
      );
      assert(tableText.includes("Активний"), `Expected 'Активний' status in creators table`);

      const statCreators = normalizeWhitespace(await page.locator("#statCreators").textContent());
      assert(statCreators === "1", `Expected statCreators=1, got '${statCreators}'`);

      const screenshot = await captureScreenshot(page, "02-admin-panel.png");

      // Switch active MetaMask account to Creator #1 via EIP-1193 accountsChanged
      await switchAccountInPage(page, 1);

      await page.waitForFunction(
        () => {
          const badges = document.getElementById("roleBadges")?.textContent || "";
          return badges.includes("Активний автор") && !badges.includes("Адміністратор");
        },
        undefined,
        { timeout: 15_000 }
      );

      const creatorBadges = normalizeWhitespace(await page.locator("#roleBadges").textContent());
      return {
        details: `Registered ${creatorDisplayName} (${shortAddress(creatorSpec.address)}); tx confirmed ('${confirmedMsg}'); switched to Creator #1 with badges [${creatorBadges}].`,
        screenshot
      };
    });

    // ========================================================================
    // T04 — Campaign Creation with IPFS CID
    // ========================================================================
    const campaign1Title = "Сонячна мікростанція для університетської лабораторії";
    const campaign1Category = "Технології";
    const campaign1Description =
      "Збір коштів на встановлення автономної сонячної панелі, інвертора та системи телеметрії для студентських досліджень.";

    await runScenario("T04", "Campaign Creation with IPFS CID", async () => {
      await switchTabAndWait(page, "create");
      await dismissTxBannerIfVisible(page);

      const creatorNotice = normalizeWhitespace(
        await page.locator("#creatorRoleNoticeText").textContent()
      );
      assert(
        creatorNotice.includes("статус активного автора"),
        `Expected active creator notice on Create tab, got '${creatorNotice}'`
      );

      await page.fill("#campaignTitle", campaign1Title);
      await page.selectOption("#campaignCategory", campaign1Category);
      await page.fill("#campaignDescription", campaign1Description);
      await page.fill("#campaignGoal", "1.0");
      await page.fill("#campaignDurationValue", "10");
      await page.selectOption("#campaignDurationUnit", "60");

      await page.click("#createCampaignBtn");

      await waitForTxConfirmed(page);
      await page.waitForSelector("#panel-campaigns.active", { state: "visible", timeout: 15_000 });

      const card1 = campaignCardLocator(page, 1);
      await card1.waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForFunction(
        () => {
          const btn = document.getElementById("createCampaignBtn") as HTMLButtonElement | null;
          return Boolean(btn && !btn.disabled);
        },
        undefined,
        { timeout: 15_000 }
      );

      const cardTitle = normalizeWhitespace(await card1.locator(".campaign-title").textContent());
      const cardDesc = normalizeWhitespace(await card1.locator(".campaign-desc").textContent());
      const cardCid = normalizeWhitespace(await card1.locator(".cid-value").textContent());
      const cardText = normalizeWhitespace(await card1.textContent());
      const previewCid = normalizeWhitespace(await page.locator("#ipfsPreviewCid").textContent());

      assert(cardTitle === campaign1Title, `Expected title '${campaign1Title}', got '${cardTitle}'`);
      assert(cardDesc === campaign1Description, `Expected IPFS description to render on card`);
      assert(cardText.includes(campaign1Category), `Expected category '${campaign1Category}' on card`);
      assert(cardCid.startsWith("bafkrei"), `Expected IPFS CIDv1 starting with 'bafkrei', got '${cardCid}'`);
      assert(previewCid === cardCid, `Expected preview CID '${previewCid}' to match card CID '${cardCid}'`);
      assert(cardText.includes("Активна"), `Expected 'Активна' badge on Campaign #1`);

      const statCampaigns = normalizeWhitespace(await page.locator("#statCampaigns").textContent());
      assert(statCampaigns === "1", `Expected statCampaigns=1, got '${statCampaigns}'`);

      const screenshot = await captureScreenshot(page, "03-campaign-created-ipfs.png");

      return {
        details: `Created Campaign #1 with real IPFS CIDv1 (${cardCid}), goal 1 ETH, duration 10 min; rendered title, category '${campaign1Category}', and description from IPFS.`,
        screenshot
      };
    });

    // ========================================================================
    // T05 — Contribution from Backer Account & Live UI Update
    // ========================================================================
    await runScenario("T05", "Contribution from Backer Account & Live UI Update", async () => {
      await switchAccountInPage(page, 2);
      await switchTabAndWait(page, "campaigns");
      await page.waitForFunction(
        () => {
          const badges = document.getElementById("roleBadges")?.textContent || "";
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c1 = cards.find(
            (el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#1"
          );
          const box = c1?.querySelector(".user-contribution-box")?.textContent || "";
          return !badges.includes("Активний автор") && box.includes("Ви ще не підтримали");
        },
        undefined,
        { timeout: 15_000 }
      );
      await dismissTxBannerIfVisible(page);

      const card1 = campaignCardLocator(page, 1);
      await card1.locator('[data-contribute-input="1"]').fill("1.5");
      await card1.locator('button[data-action="contribute"][data-campaign-id="1"]').click();

      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const grid = document.getElementById("campaignsGrid")?.textContent || "";
          return grid.includes("1.5 ETH") && grid.includes("150.0%") && grid.includes("150 CFR");
        },
        undefined,
        { timeout: 15_000 }
      );

      const cardText = normalizeWhitespace(await card1.textContent());
      const userBoxText = normalizeWhitespace(
        await card1.locator(".user-contribution-box").textContent()
      );

      assert(cardText.includes("1.5 ETH"), `Expected 1.5 ETH totalRaised on card: '${cardText}'`);
      assert(cardText.includes("150.0%"), `Expected 150.0% progress on card: '${cardText}'`);
      assert(
        userBoxText.includes("Ваш внесок: 1.5 ETH"),
        `Expected Backer #1 contribution '1.5 ETH' in user box: '${userBoxText}'`
      );
      assert(
        userBoxText.includes("150 CFR"),
        `Expected expected reward '150 CFR' in user box: '${userBoxText}'`
      );

      return {
        details: `Backer #1 (${shortAddress(
          HARDHAT_ACCOUNTS[2].address
        )}) contributed 1.5 ETH to Campaign #1; UI live-updated to 1.5 ETH (150.0%), user contribution 1.5 ETH, expected reward 150 CFR.`
      };
    });

    // ========================================================================
    // T06 — Error Handling on Invalid Transactions (Ukrainian Decoding, No Raw Hex)
    // ========================================================================
    await runScenario(
      "T06",
      "Error Handling on Invalid Transactions (Ukrainian Decoding, No Raw Hex)",
      async () => {
        // Sub-case A: Finalize Campaign #1 BEFORE deadline as Backer #1
        await switchTabAndWait(page, "campaigns");
        await dismissTxBannerIfVisible(page);

        const card1 = campaignCardLocator(page, 1);
        await card1.locator('button[data-action="finalize"][data-campaign-id="1"]').click();

        const earlyFinalizeErr = await waitForTxError(page);
        assert(
          earlyFinalizeErr.toLowerCase().includes("дедлайн"),
          `Expected Ukrainian deadline error for CampaignStillActive, got '${earlyFinalizeErr}'`
        );
        assert(
          !/0x[0-9a-fA-F]{10,}/.test(earlyFinalizeErr),
          `Raw hex leaked into error banner: '${earlyFinalizeErr}'`
        );

        const screenshot = await captureScreenshot(page, "04-error-decoding-uk.png");

        // Sub-case B: Non-creator (Backer #1) attempts to create a campaign
        await dismissTxBannerIfVisible(page);
        await switchTabAndWait(page, "create");

        await page.fill("#campaignTitle", "Неавторизована тестова кампанія");
        await page.selectOption("#campaignCategory", "Інше");
        await page.fill(
          "#campaignDescription",
          "Перевірка відхилення створення кампанії від акаунта без ролі CREATOR_ROLE."
        );
        await page.fill("#campaignGoal", "0.5");
        await page.fill("#campaignDurationValue", "10");
        await page.selectOption("#campaignDurationUnit", "60");

        await page.click("#createCampaignBtn");

        const notCreatorErr = await waitForTxError(page);
        await page.waitForFunction(
          () => {
            const btn = document.getElementById("createCampaignBtn") as HTMLButtonElement | null;
            return Boolean(btn && !btn.disabled);
          },
          undefined,
          { timeout: 15_000 }
        );

        assert(
          notCreatorErr.includes("зареєстрований") && notCreatorErr.includes("активний автор"),
          `Expected Ukrainian NotActiveCreator error, got '${notCreatorErr}'`
        );
        assert(
          !/0x[0-9a-fA-F]{10,}/.test(notCreatorErr),
          `Raw hex leaked into NotActiveCreator banner: '${notCreatorErr}'`
        );

        const statCampaigns = normalizeWhitespace(
          await page.locator("#statCampaigns").textContent()
        );
        assert(
          statCampaigns === "1",
          `Campaign count should remain 1 after rejected tx, got '${statCampaigns}'`
        );

        return {
          details: `Decoded both contract reverts in Ukrainian with zero raw hex: (1) '${earlyFinalizeErr}'; (2) '${notCreatorErr}'.`,
          screenshot
        };
      }
    );

    // ========================================================================
    // T07 — Finalize Successful, Creator Pull Payout & Backer CFR Reward Claim
    // ========================================================================
    await runScenario(
      "T07",
      "Finalize Successful, Creator Pull Payout & Backer CFR Reward Claim",
      async () => {
        const provider = walletBridge.getProvider();
        const creatorAddr = HARDHAT_ACCOUNTS[1].address;
        const backer1Addr = HARDHAT_ACCOUNTS[2].address;

        // Advance Hardhat EVM clock past Campaign #1's 10-minute deadline
        await hardhatRpcOrThrow("evm_increaseTime", [700]);
        await hardhatRpcOrThrow("evm_mine", []);

        await switchTabAndWait(page, "campaigns");
        await dismissTxBannerIfVisible(page);
        await page.click("#refreshCampaignsBtn");

        const card1 = campaignCardLocator(page, 1);
        await page.waitForFunction(
          () => {
            const cards = document.querySelectorAll("#campaignsGrid article.campaign-card");
            return Boolean(cards[0]?.textContent?.includes("Дедлайн минув"));
          },
          undefined,
          { timeout: 15_000 }
        );

        // Finalize Campaign #1
        await card1.locator('button[data-action="finalize"][data-campaign-id="1"]').click();
        await waitForTxConfirmed(page);

        await page.waitForFunction(
          () => {
            const badge = document.querySelector(
              "#campaignsGrid article.campaign-card .campaign-top > .badge"
            );
            return badge?.textContent?.trim() === "Успішна";
          },
          undefined,
          { timeout: 15_000 }
        );

        // Switch to Creator #1 and pull funds
        const creatorBalanceBefore = await provider.getBalance(creatorAddr);
        await switchAccountInPage(page, 1);
        await dismissTxBannerIfVisible(page);

        const withdrawBtn = card1.locator('button[data-action="withdraw"][data-campaign-id="1"]');
        await withdrawBtn.waitFor({ state: "visible", timeout: 15_000 });
        await withdrawBtn.click();
        await waitForTxConfirmed(page);

        await page.waitForFunction(
          () => {
            const badge = document.querySelector(
              "#campaignsGrid article.campaign-card .campaign-top > .badge"
            );
            return badge?.textContent?.trim() === "Виплачено";
          },
          undefined,
          { timeout: 15_000 }
        );

        const creatorBalanceAfter = await provider.getBalance(creatorAddr);
        const creatorDelta = creatorBalanceAfter - creatorBalanceBefore;
        assert(
          creatorDelta > ethers.parseEther("1.49"),
          `Expected Creator #1 balance increase > 1.49 ETH, got ${ethers.formatEther(creatorDelta)} ETH`
        );

        // Switch to Backer #1 and claim 150 CFR reward
        await switchAccountInPage(page, 2);
        await dismissTxBannerIfVisible(page);

        const cfrBefore = normalizeWhitespace(await page.locator("#cfrBalance").textContent());
        assert(cfrBefore === "0 CFR", `Expected Backer #1 CFR balance '0 CFR' before claim, got '${cfrBefore}'`);

        const claimRewardBtn = card1.locator(
          'button[data-action="claim-reward"][data-campaign-id="1"]'
        );
        await claimRewardBtn.waitFor({ state: "visible", timeout: 15_000 });
        await claimRewardBtn.click();
        await waitForTxConfirmed(page);

        await page.waitForFunction(
          () => {
            const cfr = document.getElementById("cfrBalance")?.textContent?.trim();
            const grid = document.getElementById("campaignsGrid")?.textContent || "";
            return cfr === "150 CFR" && grid.includes("Винагороду CFR отримано ✓");
          },
          undefined,
          { timeout: 15_000 }
        );

        const card1TextAfter = normalizeWhitespace(await card1.textContent());
        assert(
          card1TextAfter.includes("Винагороду CFR отримано ✓"),
          `Expected claimed reward badge on Campaign #1 card`
        );

        return {
          details: `Campaign #1 finalized -> Успішна -> Creator #1 pulled +${Number(
            ethers.formatEther(creatorDelta)
          ).toFixed(4)} ETH (state Виплачено) -> Backer #1 (${shortAddress(
            backer1Addr
          )}) claimed CFR reward (0 CFR -> 150 CFR).`
        };
      }
    );

    // ========================================================================
    // T08 — Failed Campaign & Pull Refund
    // ========================================================================
    await runScenario("T08", "Failed Campaign & Pull Refund", async () => {
      const provider = walletBridge.getProvider();
      const backer2Addr = HARDHAT_ACCOUNTS[3].address;

      // Switch to Creator #1 and create Campaign #2 (5.0 ETH goal, 10 min duration)
      await switchAccountInPage(page, 1);
      await page.waitForFunction(
        () => (document.getElementById("roleBadges")?.textContent || "").includes("Активний автор"),
        undefined,
        { timeout: 15_000 }
      );
      await switchTabAndWait(page, "create");
      await dismissTxBannerIfVisible(page);

      await page.fill("#campaignTitle", "Автономна метеостанція для екомоніторингу");
      await page.selectOption("#campaignCategory", "Екологія");
      await page.fill(
        "#campaignDescription",
        "Кампанія для перевірки механізму Pull Refund: якщо ціль 5 ETH не досягнута до дедлайну, вкладники повертають 100% внеску."
      );
      await page.fill("#campaignGoal", "5.0");
      await page.fill("#campaignDurationValue", "10");
      await page.selectOption("#campaignDurationUnit", "60");
      await page.click("#createCampaignBtn");

      await waitForTxConfirmed(page);
      await page.waitForSelector("#panel-campaigns.active", { state: "visible", timeout: 15_000 });

      const card2 = campaignCardLocator(page, 2);
      await card2.waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForFunction(
        () => {
          const btn = document.getElementById("createCampaignBtn") as HTMLButtonElement | null;
          return Boolean(btn && !btn.disabled);
        },
        undefined,
        { timeout: 15_000 }
      );

      // Switch to Backer #2 (#3) and contribute 0.5 ETH
      await switchAccountInPage(page, 3);
      await page.waitForFunction(
        () => {
          const badges = document.getElementById("roleBadges")?.textContent || "";
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c2 = cards.find(
            (el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#2"
          );
          const box = c2?.querySelector(".user-contribution-box")?.textContent || "";
          return !badges.includes("Активний автор") && box.includes("Ви ще не підтримали");
        },
        undefined,
        { timeout: 15_000 }
      );
      await dismissTxBannerIfVisible(page);

      await card2.locator('[data-contribute-input="2"]').fill("0.5");
      await card2.locator('button[data-action="contribute"][data-campaign-id="2"]').click();
      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c2 = cards.find((el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#2");
          return Boolean(c2?.textContent?.includes("0.5 ETH") && c2?.textContent?.includes("10.0%"));
        },
        undefined,
        { timeout: 15_000 }
      );

      // Advance Hardhat EVM clock past Campaign #2's 10-minute deadline
      await hardhatRpcOrThrow("evm_increaseTime", [700]);
      await hardhatRpcOrThrow("evm_mine", []);

      await dismissTxBannerIfVisible(page);
      await page.click("#refreshCampaignsBtn");

      await page.waitForFunction(
        () => {
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c2 = cards.find((el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#2");
          return Boolean(c2?.textContent?.includes("Дедлайн минув"));
        },
        undefined,
        { timeout: 15_000 }
      );

      // Finalize Campaign #2 -> Failed ("Провалена")
      await card2.locator('button[data-action="finalize"][data-campaign-id="2"]').click();
      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c2 = cards.find((el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#2");
          const badge = c2?.querySelector(".campaign-top > .badge");
          return badge?.textContent?.trim() === "Провалена";
        },
        undefined,
        { timeout: 15_000 }
      );

      // Backer #2 claims pull refund
      const backer2BalanceBefore = await provider.getBalance(backer2Addr);
      await dismissTxBannerIfVisible(page);

      const refundBtn = card2.locator('button[data-action="claim-refund"][data-campaign-id="2"]');
      await refundBtn.waitFor({ state: "visible", timeout: 15_000 });
      await refundBtn.click();
      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const cards = Array.from(
            document.querySelectorAll("#campaignsGrid article.campaign-card")
          );
          const c2 = cards.find((el) => el.querySelector(".campaign-id")?.textContent?.trim() === "#2");
          const box = c2?.querySelector(".user-contribution-box")?.textContent?.replace(/\s+/g, " ") || "";
          return box.includes("Ваш внесок: 0 ETH");
        },
        undefined,
        { timeout: 15_000 }
      );

      const backer2BalanceAfter = await provider.getBalance(backer2Addr);
      const refundDelta = backer2BalanceAfter - backer2BalanceBefore;
      assert(
        refundDelta > ethers.parseEther("0.49"),
        `Expected Backer #2 ETH balance increase > 0.49 ETH after refund, got ${ethers.formatEther(refundDelta)} ETH`
      );

      const screenshot = await captureScreenshot(page, "05-campaigns-paidout-and-failed.png");

      return {
        details: `Campaign #2 (5 ETH goal, 0.5 ETH raised) finalized -> Провалена; Backer #2 (${shortAddress(
          backer2Addr
        )}) claimed pull refund (+${Number(ethers.formatEther(refundDelta)).toFixed(4)} ETH), contribution reset to 0 ETH.`,
        screenshot
      };
    });

    // ========================================================================
    // T09 — Emergency Pause & Unpause
    // ========================================================================
    await runScenario("T09", "Emergency Pause & Unpause", async () => {
      await switchAccountInPage(page, 0);
      await page.waitForFunction(
        () => (document.getElementById("roleBadges")?.textContent || "").includes("Адміністратор"),
        undefined,
        { timeout: 15_000 }
      );
      await switchTabAndWait(page, "admin");
      await dismissTxBannerIfVisible(page);

      await page.waitForFunction(
        () => document.getElementById("toggleCfPauseBtn")?.textContent?.trim() === "Поставити на паузу",
        undefined,
        { timeout: 15_000 }
      );

      // Pause Crowdfunding
      await page.click("#toggleCfPauseBtn");
      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const banner = document.getElementById("pausedBanner");
          const status = document.getElementById("statContractStatus")?.textContent?.trim();
          const btn = document.getElementById("toggleCfPauseBtn")?.textContent?.trim();
          return Boolean(
            banner &&
              !banner.classList.contains("hidden") &&
              status === "На паузі" &&
              btn === "Відновити роботу"
          );
        },
        undefined,
        { timeout: 15_000 }
      );

      // Unpause Crowdfunding
      await dismissTxBannerIfVisible(page);
      await page.click("#toggleCfPauseBtn");
      await waitForTxConfirmed(page);

      await page.waitForFunction(
        () => {
          const banner = document.getElementById("pausedBanner");
          const status = document.getElementById("statContractStatus")?.textContent?.trim();
          const btn = document.getElementById("toggleCfPauseBtn")?.textContent?.trim();
          return Boolean(
            banner &&
              banner.classList.contains("hidden") &&
              status === "Активний" &&
              btn === "Поставити на паузу"
          );
        },
        undefined,
        { timeout: 15_000 }
      );

      return {
        details: `Admin #0 paused Crowdfunding (#pausedBanner visible, status 'На паузі') and unpaused it (#pausedBanner hidden, status 'Активний').`
      };
    });

    // ========================================================================
    // T10 — Event Indexer Operation History & Filtering
    // ========================================================================
    await runScenario("T10", "Event Indexer Operation History & Filtering", async () => {
      await switchTabAndWait(page, "history");
      await dismissTxBannerIfVisible(page);

      const latestBlock = await walletBridge.getProvider().getBlockNumber();

      // Trigger fresh sync/fetch on History tab and wait until latest block is indexed
      await page.click("#refreshHistoryBtn");

      await page.waitForFunction(
        (minBlock: number) => {
          const badge = document.getElementById("indexerHealthBadge");
          const tabCount = Number(document.getElementById("historyTabCount")?.textContent?.trim() || "0");
          const rows = document.querySelectorAll("#eventsTableBody tr");
          const hasEmpty = Boolean(document.querySelector("#eventsTableBody .table-empty"));
          const summary = document.getElementById("historyMetaSummary")?.textContent || "";
          const blockMatch = summary.match(/#(\d+)/);
          const syncedBlock = blockMatch ? Number(blockMatch[1]) : 0;
          return Boolean(
            badge?.classList.contains("pill-ok") &&
              syncedBlock >= minBlock &&
              tabCount >= 13 &&
              rows.length >= 13 &&
              !hasEmpty
          );
        },
        latestBlock,
        { timeout: 20_000 }
      );

      const healthText = normalizeWhitespace(await page.locator("#indexerHealthText").textContent());
      assert(healthText.includes("Індексатор активний"), `Expected online indexer badge, got '${healthText}'`);

      const totalIndexed = Number(
        normalizeWhitespace(await page.locator("#historyTabCount").textContent())
      );
      assert(totalIndexed >= 10, `Expected totalIndexed >= 10, got ${totalIndexed}`);

      // Verify ALL unfiltered rows render real formatted timestamps (never "—")
      const unfilteredTimestamps = await page.locator("#eventsTableBody tr").evaluateAll((rows) =>
        rows.map((tr) => {
          const tsEl = tr.querySelector("td:first-child .muted.small-text");
          return (tsEl?.textContent || "").trim();
        })
      );

      assert(
        unfilteredTimestamps.length >= 10,
        `Expected >= 10 rendered event rows, got ${unfilteredTimestamps.length}`
      );
      for (const ts of unfilteredTimestamps) {
        assert(
          ts !== "" && ts !== "—" && /\d{2}\.\d{2}\.\d{4}/.test(ts),
          `Expected real formatted timestamp in history row, got '${ts}'`
        );
      }

      // Filter by Campaign ID = 1
      await page.fill("#filterCampaignId", "1");
      await page.click('#historyFiltersForm button[type="submit"]');

      await page.waitForFunction(
        (allTotal: number) => {
          const rows = Array.from(document.querySelectorAll("#eventsTableBody tr"));
          if (rows.length === 0 || rows.length >= allTotal) return false;
          return rows.every(
            (tr) => tr.querySelector("td:nth-child(3)")?.textContent?.trim() === "#1"
          );
        },
        totalIndexed,
        { timeout: 15_000 }
      );

      const filteredRowInfo = await page.locator("#eventsTableBody tr").evaluateAll((rows) =>
        rows.map((tr) => ({
          campaignCell: (tr.querySelector("td:nth-child(3)")?.textContent || "").trim(),
          timestamp: (tr.querySelector("td:first-child .muted.small-text")?.textContent || "").trim(),
          eventName: (tr.querySelector("td:nth-child(2) .mono")?.textContent || "").trim()
        }))
      );

      assert(
        filteredRowInfo.length >= 5 && filteredRowInfo.length < totalIndexed,
        `Expected filtered Campaign #1 rows to narrow (5..${totalIndexed - 1}), got ${filteredRowInfo.length}`
      );
      for (const row of filteredRowInfo) {
        assert(row.campaignCell === "#1", `Filtered row had unexpected campaign cell '${row.campaignCell}'`);
        assert(
          row.timestamp !== "—" && /\d{2}\.\d{2}\.\d{4}/.test(row.timestamp),
          `Filtered row had invalid timestamp '${row.timestamp}'`
        );
      }

      const tabCountAfterFilter = Number(
        normalizeWhitespace(await page.locator("#historyTabCount").textContent())
      );
      const summaryText = normalizeWhitespace(await page.locator("#historyMetaSummary").textContent());

      assert(
        tabCountAfterFilter === totalIndexed,
        `Expected totalIndexed (${totalIndexed}) to remain unchanged after filter, got ${tabCountAfterFilter}`
      );
      assert(
        summaryText.includes(`Показано ${filteredRowInfo.length} із ${totalIndexed}`),
        `Unexpected history summary after filter: '${summaryText}'`
      );

      const screenshot = await captureScreenshot(page, "06-indexer-operation-history.png");

      return {
        details: `Indexer online ('${healthText}'); verified ${totalIndexed} indexed events with real formatted timestamps; filtering by Campaign #1 narrowed to ${filteredRowInfo.length} rows while preserving totalIndexed=${totalIndexed}.`,
        screenshot
      };
    });

    // Strict check: fail suite if any uncaught JS page error or unexpected console error occurred
    assert(
      pageErrors.length === 0,
      `Uncaught browser page errors detected (${pageErrors.length}): ${pageErrors.join(" | ")}`
    );
    assert(
      consoleErrors.length === 0,
      `Unexpected browser console errors detected (${consoleErrors.length}): ${consoleErrors.join(" | ")}`
    );
  } catch (err) {
    fatalError = err;
  } finally {
    await cleanup();

    const passedCount = scenarios.filter((s) => s.status === "passed").length;
    const failedCount = scenarios.filter((s) => s.status === "failed").length;
    const overallPassed =
      !fatalError &&
      passedCount === 10 &&
      failedCount === 0 &&
      pageErrors.length === 0 &&
      consoleErrors.length === 0;

    const report: E2EJsonReport = {
      suite: "CrowdFund dApp Real Browser Playwright E2E Suite",
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - suiteStart,
      browserExecutable,
      viewport: { width: 1440, height: 1100 },
      walletBridge: {
        type: "EIP-1193 Test Wallet Bridge (real ethers.Wallet signers -> live Hardhat node)",
        note:
          "Automated headless browser verification uses an injected EIP-1193 window.ethereum bridge " +
          "backed by real ethers.Wallet signers for Hardhat local accounts (#0-#3) broadcasting real " +
          "signed transactions to the live Hardhat node, real Event Indexer, " +
          ((process.env.IPFS_MODE || "local").toLowerCase() === "kubo"
            ? "real IPFS Kubo daemon (IPFS_MODE=kubo), "
            : "local offline IPFS CIDv1 gateway (IPFS_MODE=local), ") +
          "and real Vite frontend.",
        rpcUrl: HARDHAT_RPC_URL,
        accounts: HARDHAT_ACCOUNTS.map(({ index, label, address }) => ({ index, label, address }))
      },
      summary: {
        total: scenarios.length,
        passed: passedCount,
        failed: failedCount,
        pageErrors: pageErrors.length,
        consoleErrors: consoleErrors.length,
        overallStatus: overallPassed ? "PASSED" : "FAILED"
      },
      scenarios,
      pageErrors,
      consoleErrors
    };

    if (WRITE_EVIDENCE_ARTIFACTS) {
      writeReports(report);
      console.log(`\n[e2e] Reports written to:`);
      console.log(`  - ${JSON_REPORT_PATH}`);
      console.log(`  - ${TXT_REPORT_PATH}`);
    }
    console.log(
      `[e2e] Final status: ${report.summary.overallStatus} (${passedCount}/${scenarios.length} passed, ` +
        `pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length})`
    );

    if (!overallPassed) {
      if (fatalError) {
        console.error("[e2e] Suite terminated with error:", fatalError);
      }
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error("[e2e] Unhandled fatal error:", err);
  process.exit(1);
});

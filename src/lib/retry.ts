/**
 * Retries API handlers when a database call fails for a passing reason, such as a burst of
 * 120 students pressing Start together. Harmless with the embedded database; kept as a safety net.
 */

// The connection never opened, so nothing reached the database: always safe to retry.
const CONNECT_CODES = new Set(["CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "53300", "57P03"]);
const CONNECT_TEXT = /bouncer config error|too many connections|remaining connection slots|the database system is starting up|compute is starting/i;

// The connection dropped mid-request: the work may or may not have happened. Only safe for repeatable handlers.
// 53200: the database briefly ran out of memory under load; a repeatable read can safely try again.
const DROP_CODES = new Set(["ECONNRESET", "EPIPE", "ETIMEDOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "57P01", "53200"]);
const DROP_TEXT = /terminating connection|connection terminated|socket hang up/i;

type Err = { code?: unknown; message?: unknown };

export function isConnectError(e: unknown): boolean {
  const { code, message } = (e ?? {}) as Err;
  return CONNECT_CODES.has(String(code)) || CONNECT_TEXT.test(String(message ?? ""));
}

export function isDropError(e: unknown): boolean {
  const { code, message } = (e ?? {}) as Err;
  return DROP_CODES.has(String(code)) || DROP_TEXT.test(String(message ?? ""));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The database says it is overloaded (out of memory, too many connections). Hammering it makes things worse:
// try once more, after a long, random pause.
const OVERLOAD = /out of memory|cannot allocate memory|too many connection|remaining connection slots|could not fork/i;
const isOverload = (e: unknown) => ["53200", "53300"].includes(String((e as Err)?.code)) || OVERLOAD.test(String((e as Err)?.message ?? ""));

export async function withRetry<T>(fn: () => Promise<T>, repeatable: boolean, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const retry = isConnectError(e) || (repeatable && isDropError(e));
      if (!retry || i >= tries - 1) throw e;
      if (isOverload(e)) {
        if (i >= 1) throw e;
        await sleep(1500 + Math.random() * 2500);
      } else {
        // Back off with jitter so a burst of retries doesn't arrive at the same instant.
        await sleep(300 * 2 ** i + Math.random() * 400);
      }
    }
  }
}

/**
 * Wraps a route handler. `repeatable` handlers (reads, and writes that give the same result when repeated)
 * are also retried after a dropped connection. Each attempt gets a fresh copy of the request body.
 */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>, opts: { repeatable: boolean }) {
  return async (...args: A): Promise<Response> => {
    const [first, ...rest] = args;
    const req = first instanceof Request ? first : null;
    return withRetry(() => handler(...((req ? [req.clone(), ...rest] : args) as A)), opts.repeatable);
  };
}

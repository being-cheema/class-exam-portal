import { clientIp, ipAllowed } from "./ip";
import { getSettings } from "./settings";

export type Gate = { ok: boolean; ip: string };

/** The student side may be used only from the allowed (campus) networks. */
export async function examGate(h: Headers): Promise<Gate> {
  const settings = await getSettings();
  const ip = clientIp(h);
  return { ok: ipAllowed(ip, settings.allowedIps), ip };
}

export const OFF_CAMPUS = "This exam can only be taken from the lab network.";

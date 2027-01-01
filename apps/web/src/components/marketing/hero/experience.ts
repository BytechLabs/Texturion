type Connection = Partial<EventTarget> & {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
};

type Hardware = {
  connection?: Connection;
  deviceMemory?: number;
  hardwareConcurrency?: number;
};

export type Experience = "still" | "poster" | "depth";

// Hardware and connection hints are coarse and sometimes absent. A missing
// hint never counts against a device. Respect explicit preferences first.
export function experience(device: Hardware, reduced: boolean): Experience {
  const { connection, deviceMemory: ram, hardwareConcurrency: cores } = device;
  const network = connection?.effectiveType;
  const limitedRam = ram !== undefined && ram > 0 && ram <= 4;
  const limitedCpu = cores !== undefined && cores > 0 && cores <= 4;
  if (
    reduced ||
    connection?.saveData ||
    network === "slow-2g" ||
    network === "2g" ||
    (limitedRam && limitedCpu) ||
    (limitedRam && ram <= 2) ||
    (limitedCpu && cores <= 2)
  ) {
    return "still";
  }
  // A connection can report 4G and still offer less than 1.6 Mbit/s.
  const speed = connection?.downlink;
  const slow = network === "3g" || (speed !== undefined && speed > 0 && speed <= 1.6);
  return limitedRam || limitedCpu || slow ? "poster" : "depth";
}

export function watchExperience(apply: (value: Experience) => void) {
  const device: Hardware = navigator;
  const preferences = matchMedia(
    "(prefers-reduced-motion: reduce), (prefers-reduced-data: reduce), (update: slow)",
  );
  const update = () => apply(experience(device, preferences.matches));
  update();
  preferences.addEventListener("change", update);
  device.connection?.addEventListener?.("change", update);
  return () => {
    preferences.removeEventListener("change", update);
    device.connection?.removeEventListener?.("change", update);
  };
}

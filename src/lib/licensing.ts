/** The Gilgit-Baltistan exploration-licence process, in order (see migration 0007). */
export const LICENCE_STAGES = [
  { key: "documents", label: "Documents submitted", short: "Documents" },
  { key: "survey", label: "Topography map (surveyor)", short: "Survey map" },
  { key: "committee", label: "Mines Committee", short: "Committee" },
  { key: "epa_noc", label: "EPA NOC", short: "EPA NOC" },
  { key: "agreement", label: "Mineral agreement", short: "Agreement" },
  { key: "el_fee", label: "EL fee", short: "EL fee" },
  { key: "granted", label: "Licence granted", short: "Granted" },
] as const;

export type LicenceStage = (typeof LICENCE_STAGES)[number]["key"];

export const stageIndex = (stage: string | null | undefined) => LICENCE_STAGES.findIndex((s) => s.key === stage);

export const stageLabel = (stage: string | null | undefined) => LICENCE_STAGES.find((s) => s.key === stage)?.label ?? "Not set";

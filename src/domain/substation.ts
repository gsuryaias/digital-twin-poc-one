import type { SubstationAsset } from "./types";

export const SUBSTATION_ORIGIN = {
  longitude: 79.4177,
  latitude: 13.6289,
  height: 248
};

export const PRIMARY_ASSET_ID = "ptr-1";

export const ASSET_GROUPS = [
  "132 kV Incoming Line Bays",
  "132 kV Double Bus",
  "132/33 kV Transformer Bays",
  "33 kV Bus & Feeders",
  "Reactive Compensation",
  "Auxiliary Systems",
  "Perimeter & Civil"
];

export const SUBSTATION_ASSETS: SubstationAsset[] = [
  asset("yard-132-33", "132/33 kV AIS Substation Yard", "yard", "132kV", "Perimeter & Civil", 0, 0),
  asset("line-132-vkota-1", "132 kV V-Kota Line Bay", "feeder", "132kV", "132 kV Incoming Line Bays", -72, 58),
  asset("line-132-santhipuram-1", "132 kV Santhipuram Line Bay 1", "feeder", "132kV", "132 kV Incoming Line Bays", 72, 58),
  asset("bus-132-main-1", "132 kV Main Bus 1", "busbar", "132kV", "132 kV Double Bus", 0, 68),
  asset("bus-132-main-2", "132 kV Main Bus 2", "busbar", "132kV", "132 kV Double Bus", 0, 48),
  asset("bay-132-bus-coupler", "132 kV Bus Coupler Bay", "breaker", "132kV", "132 kV Double Bus", 0, 58),
  asset("ptr-1", "PTR-1 132/33 kV 31.5 MVA", "transformer", "132kV", "132/33 kV Transformer Bays", -42, -10),
  asset("ptr-2", "PTR-2 132/33 kV 31.5 MVA", "transformer", "132kV", "132/33 kV Transformer Bays", 42, -10),
  asset("bus-33-section-1", "33 kV Bus Section 1", "busbar", "33kV", "33 kV Bus & Feeders", -42, -68),
  asset("bus-33-section-2", "33 kV Bus Section 2", "busbar", "33kV", "33 kV Bus & Feeders", 42, -68),
  asset("bay-33-bus-coupler", "33 kV Bus Coupler VCB", "breaker", "33kV", "33 kV Bus & Feeders", 0, -76),
  asset("feeder-33-town", "33 kV Town Feeder", "feeder", "33kV", "33 kV Bus & Feeders", -96, -104),
  asset("feeder-33-rural", "33 kV Rural Feeder", "feeder", "33kV", "33 kV Bus & Feeders", -58, -104),
  asset("feeder-33-agri", "33 kV Agriculture Feeder", "feeder", "33kV", "33 kV Bus & Feeders", -20, -104),
  asset("feeder-33-industrial", "33 kV Industrial Feeder", "feeder", "33kV", "33 kV Bus & Feeders", 20, -104),
  asset("feeder-33-pump", "33 kV Pumping Feeder", "feeder", "33kV", "33 kV Bus & Feeders", 58, -104),
  asset("feeder-33-spare", "33 kV Spare Feeder", "feeder", "33kV", "33 kV Bus & Feeders", 96, -104),
  asset("cap-bank-33-1", "33 kV 2 x 5 MVAR Capacitor Bank", "auxiliary", "33kV", "Reactive Compensation", 126, -52),
  asset("control-building", "Control & Relay Building", "building", "aux", "Auxiliary Systems", -126, -34),
  asset("battery-system", "220 V DC Battery System", "auxiliary", "aux", "Auxiliary Systems", -134, -56),
  asset("fire-detection", "Transformer Fire Protection", "auxiliary", "aux", "Auxiliary Systems", 0, -10),
  asset("perimeter-fence", "Perimeter Fence", "fence", "aux", "Perimeter & Civil", 0, 0)
];

export const ALL_ASSETS = SUBSTATION_ASSETS;

export function getAssetById(assetId: string) {
  return ALL_ASSETS.find((asset) => asset.id === assetId);
}

function asset(
  id: string,
  name: SubstationAsset["name"],
  type: SubstationAsset["type"],
  voltageLevel: SubstationAsset["voltageLevel"],
  bay: string,
  east: number,
  north: number
): SubstationAsset {
  return {
    id,
    name,
    type,
    voltageLevel,
    bay,
    parentId: id === "yard-132-33" ? undefined : "yard-132-33",
    position: { east, north },
    geometry: { kind: type === "busbar" || type === "fence" ? "line" : type === "yard" ? "compound" : "point" },
    modelRef: {
      externalId: `APTRANSCO-POC:${id}`
    }
  };
}

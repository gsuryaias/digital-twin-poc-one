import { useEffect, useRef } from "react";
import {
  ArcGisMapServerImageryProvider,
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Color,
  ColorMaterialProperty,
  ConstantProperty,
  EllipsoidTerrainProvider,
  Entity,
  HeadingPitchRange,
  HeadingPitchRoll,
  HorizontalOrigin,
  ImageryLayer,
  Ion,
  LabelStyle,
  Math as CesiumMath,
  Matrix4,
  NearFarScalar,
  PolygonHierarchy,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  ShadowMode,
  Terrain,
  Transforms,
  VerticalOrigin,
  Viewer
} from "cesium";
import { SUBSTATION_ORIGIN } from "../domain/substation";
import type { TelemetrySample, VoltageLevel } from "../domain/types";

interface CesiumSceneProps {
  selectedAssetId: string;
  samples: Record<string, TelemetrySample>;
  onSelectAsset: (assetId: string) => void;
}

type LocalPoint = { east: number; north: number; up: number };

const VOLTAGE_COLOR: Record<VoltageLevel, Color> = {
  "400kV": Color.fromCssColorString("#dca24a"),
  "220kV": Color.fromCssColorString("#66b7d8"),
  "132kV": Color.fromCssColorString("#8bb5c3"),
  "33kV": Color.fromCssColorString("#82b47c"),
  aux: Color.fromCssColorString("#9aa7ad")
};

const CONCRETE = Color.fromCssColorString("#626b6f");
const GRAVEL = Color.fromCssColorString("#313b3f");
const ROAD = Color.fromCssColorString("#20292d");
const STEEL = Color.fromCssColorString("#8f9ca5");
const DARK_STEEL = Color.fromCssColorString("#4f5c63");
const PORCELAIN = Color.fromCssColorString("#dce7df");
const TRANSFORMER = Color.fromCssColorString("#617985");
const RADIATOR = Color.fromCssColorString("#3f5058");
const BUILDING = Color.fromCssColorString("#c5cbd0");
const GLASS = Color.fromCssColorString("#2b6576");
const COPPER = Color.fromCssColorString("#d2b16f");
const ROUTE_HV = Color.fromCssColorString("#7cd7ff");
const ROUTE_LV = Color.fromCssColorString("#8cff87");
const CONTACT_SHADOW = Color.fromCssColorString("#02070b");
const GREEN = Color.fromCssColorString("#63e66f");
const AMBER = Color.fromCssColorString("#f5b942");
const RED = Color.fromCssColorString("#ff5d4f");
const ESRI_WORLD_IMAGERY_URL = "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer";

const LINE_BAYS_132 = [
  { id: "line-132-vkota-1", label: "132 kV V-Kota", x: -72 },
  { id: "line-132-santhipuram-1", label: "132 kV Santhipuram", x: 72 }
];

const TRANSFORMERS = [
  { id: "ptr-1", label: "PTR-1 31.5 MVA", x: -42, busSection: "bus-33-section-1" },
  { id: "ptr-2", label: "PTR-2 31.5 MVA", x: 42, busSection: "bus-33-section-2" }
];

const FEEDERS_33 = [
  { id: "feeder-33-town", label: "Town", x: -96 },
  { id: "feeder-33-rural", label: "Rural", x: -58 },
  { id: "feeder-33-agri", label: "Agriculture", x: -20 },
  { id: "feeder-33-industrial", label: "Industrial", x: 20 },
  { id: "feeder-33-pump", label: "Pumping", x: 58 },
  { id: "feeder-33-spare", label: "Spare", x: 96 }
];

export default function CesiumScene({ selectedAssetId, samples, onSelectAsset }: CesiumSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const entityMapRef = useRef(new Map<string, Entity>());
  const markerMapRef = useRef(new Map<string, Entity>());
  const originRef = useRef(Matrix4.IDENTITY);
  const selectionFlyoutReadyRef = useRef(false);

  useEffect(() => {
    if (!containerRef.current || viewerRef.current) return;

    const token = import.meta.env.VITE_CESIUM_ION_TOKEN as string | undefined;
    const hasWorldTerrain = Boolean(token);
    if (token) Ion.defaultAccessToken = token;

    originRef.current = Transforms.eastNorthUpToFixedFrame(
      Cartesian3.fromDegrees(
        SUBSTATION_ORIGIN.longitude,
        SUBSTATION_ORIGIN.latitude,
        hasWorldTerrain ? SUBSTATION_ORIGIN.height : 0
      )
    );

    const viewer = new Viewer(containerRef.current, {
      animation: false,
      baseLayerPicker: false,
      fullscreenButton: false,
      geocoder: false,
      homeButton: false,
      infoBox: false,
      navigationHelpButton: false,
      sceneModePicker: false,
      selectionIndicator: false,
      timeline: false,
      baseLayer: createSatelliteBaseLayer(),
      terrain: hasWorldTerrain ? Terrain.fromWorldTerrain() : undefined,
      terrainProvider: hasWorldTerrain ? undefined : new EllipsoidTerrainProvider()
    });

    viewerRef.current = viewer;
    viewer.scene.globe.baseColor = Color.fromCssColorString("#172529");
    viewer.scene.globe.maximumScreenSpaceError = 1.75;
    viewer.scene.globe.depthTestAgainstTerrain = false;
    viewer.scene.postProcessStages.fxaa.enabled = true;
    viewer.scene.highDynamicRange = true;
    viewer.shadows = false;
    viewer.terrainShadows = ShadowMode.DISABLED;
    viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.35);
    viewer.scene.fog.enabled = true;
    viewer.scene.fog.density = 0.00016;
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 42;
    viewer.scene.screenSpaceCameraController.maximumZoomDistance = 780;
    if (viewer.scene.skyAtmosphere) viewer.scene.skyAtmosphere.show = false;
    viewer.cesiumWidget.creditContainer.setAttribute("style", "display:none");

    buildSimpleSubstation(viewer, originRef.current, entityMapRef.current, markerMapRef.current);
    focusSubstation(viewer, originRef.current);

    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((movement: { position: Cartesian2 }) => {
      const picked = viewer.scene.pick(movement.position);
      const entity = picked?.id as Entity | undefined;
      const assetId = entity?.properties?.assetId?.getValue(viewer.clock.currentTime) as string | undefined;
      if (assetId) onSelectAsset(assetId);
    }, ScreenSpaceEventType.LEFT_CLICK);

    return () => {
      handler.destroy();
      viewer.destroy();
      viewerRef.current = null;
      entityMapRef.current.clear();
      markerMapRef.current.clear();
    };
  }, [onSelectAsset]);

  useEffect(() => {
    const viewer = viewerRef.current;
    entityMapRef.current.forEach((entity, assetId) => applySelection(entity, assetId === selectedAssetId));
    viewer?.entities.values.forEach((entity) => applyRouteSelection(entity, selectedAssetId, viewer.clock.currentTime));
  }, [selectedAssetId]);

  useEffect(() => {
    markerMapRef.current.forEach((marker, assetId) => applyMarker(marker, samples[assetId], assetId === selectedAssetId));
  }, [samples, selectedAssetId]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const entity = entityMapRef.current.get(selectedAssetId);
    if (!viewer || !entity?.position) return;

    if (!selectionFlyoutReadyRef.current) {
      selectionFlyoutReadyRef.current = true;
      return;
    }

    const position = entity.position.getValue(viewer.clock.currentTime);
    if (position) {
      viewer.camera.flyToBoundingSphere(new BoundingSphere(position, selectedAssetId.includes("ptr") ? 38 : 26), {
        duration: 0.75,
        offset: new HeadingPitchRange(CesiumMath.toRadians(8), CesiumMath.toRadians(-26), selectedAssetId.includes("bus") ? 92 : 64)
      });
    }
  }, [selectedAssetId]);

  return <div ref={containerRef} className="cesium-host" aria-label="132/33 kV Cesium digital twin scene" />;
}

function buildSimpleSubstation(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  addSiteContext(viewer, origin);
  addCivilWorks(viewer, origin);
  addZoneLabel(viewer, origin, "132 kV AIS YARD", 0, 96, 21, "132kV");
  addZoneLabel(viewer, origin, "POWER TRANSFORMER BAYS", 0, 10, 15, "132kV");
  addZoneLabel(viewer, origin, "33 kV SWITCHGEAR & FEEDERS", 0, -96, 12, "33kV");

  addBusAssembly(viewer, origin, "bus-132-main-1", "132 kV Main Bus 1", "132kV", -116, 116, 68, 13.2, entityMap, markerMap);
  addBusAssembly(viewer, origin, "bus-132-main-2", "132 kV Main Bus 2", "132kV", -116, 116, 48, 13.2, entityMap, markerMap);
  addBusAssembly(viewer, origin, "bus-33-section-1", "33 kV Bus Section 1", "33kV", -116, -7, -68, 7.2, entityMap, markerMap);
  addBusAssembly(viewer, origin, "bus-33-section-2", "33 kV Bus Section 2", "33kV", 7, 116, -68, 7.2, entityMap, markerMap);

  LINE_BAYS_132.forEach((bay) => addIncomingLineBay(viewer, origin, bay.id, bay.label, bay.x, entityMap, markerMap));
  add132BusCoupler(viewer, origin, entityMap, markerMap);
  TRANSFORMERS.forEach((transformer) =>
    addTransformerBay(viewer, origin, transformer.id, transformer.label, transformer.x, entityMap, markerMap)
  );
  addFireProtectionSystem(viewer, origin, entityMap, markerMap);
  add33BusCoupler(viewer, origin, entityMap, markerMap);
  FEEDERS_33.forEach((feeder) => add33FeederBay(viewer, origin, feeder.id, feeder.label, feeder.x, entityMap, markerMap));
  addCapacitorBank(viewer, origin, entityMap, markerMap);
  addControlBuilding(viewer, origin, entityMap, markerMap);
  addLightingAndMasts(viewer, origin);
}

function addSiteContext(viewer: Viewer, origin: Matrix4) {
  addPolygon(viewer, origin, [
    { east: -260, north: -220, up: -0.04 },
    { east: 260, north: -220, up: -0.04 },
    { east: 260, north: 230, up: -0.04 },
    { east: -260, north: 230, up: -0.04 }
  ], Color.fromCssColorString("#2d383c").withAlpha(0.72));

  addPolygon(viewer, origin, [
    { east: -260, north: 138, up: 0.02 },
    { east: 260, north: 138, up: 0.02 },
    { east: 260, north: 166, up: 0.02 },
    { east: -260, north: 166, up: 0.02 }
  ], Color.fromCssColorString("#424b51").withAlpha(0.9));
  addPolygon(viewer, origin, [
    { east: -238, north: -220, up: 0.02 },
    { east: -212, north: -220, up: 0.02 },
    { east: -212, north: 230, up: 0.02 },
    { east: -238, north: 230, up: 0.02 }
  ], Color.fromCssColorString("#3a454c").withAlpha(0.88));

  [-190, -156, 168, 210].forEach((east) => addContextBuilding(viewer, origin, east, 186, 26, 16));
  [-112, -58, 42, 96, 154].forEach((east) => addContextBuilding(viewer, origin, east, 202, 34, 18));
  [-182, 178].forEach((east) => {
    addPolygon(viewer, origin, [
      { east: east - 24, north: -168, up: 0.01 },
      { east: east + 24, north: -168, up: 0.01 },
      { east: east + 24, north: -96, up: 0.01 },
      { east: east - 24, north: -96, up: 0.01 }
    ], Color.fromCssColorString("#2d4b3e").withAlpha(0.58));
  });

  for (let east = -240; east <= 240; east += 40) {
    addLine(viewer, origin, undefined, [
      { east, north: -214, up: 0.04 },
      { east, north: 226, up: 0.04 }
    ], Color.fromCssColorString("#74858e").withAlpha(0.2), 0.8);
  }
  for (let north = -200; north <= 220; north += 40) {
    addLine(viewer, origin, undefined, [
      { east: -254, north, up: 0.04 },
      { east: 254, north, up: 0.04 }
    ], Color.fromCssColorString("#74858e").withAlpha(0.2), 0.8);
  }
}

function addContextBuilding(viewer: Viewer, origin: Matrix4, east: number, north: number, width: number, length: number) {
  addGroundShadow(viewer, origin, east + 1.2, north - 1.2, width + 3, length + 3, 0.2);
  addBox(viewer, origin, undefined, undefined, east, north, 1.2, {
    x: width,
    y: length,
    z: 2.4,
    color: Color.fromCssColorString("#7d8b8f").withAlpha(0.64)
  });
  addBox(viewer, origin, undefined, undefined, east, north, 2.55, {
    x: width + 2,
    y: length + 2,
    z: 0.22,
    color: Color.fromCssColorString("#d5dadd").withAlpha(0.58)
  });
}

function createSatelliteBaseLayer() {
  return ImageryLayer.fromProviderAsync(
    ArcGisMapServerImageryProvider.fromUrl(ESRI_WORLD_IMAGERY_URL, {
      enablePickFeatures: false
    }),
    {
      brightness: 0.94,
      contrast: 1.08,
      saturation: 0.9,
      maximumAnisotropy: 16
    }
  );
}

function addCivilWorks(viewer: Viewer, origin: Matrix4) {
  addPolygon(viewer, origin, [
    { east: -154, north: -134, up: 0 },
    { east: 154, north: -134, up: 0 },
    { east: 154, north: 134, up: 0 },
    { east: -154, north: 134, up: 0 }
  ], CONCRETE.withAlpha(0.94));

  addPolygon(viewer, origin, [
    { east: -145, north: -124, up: 0.08 },
    { east: 145, north: -124, up: 0.08 },
    { east: 145, north: 124, up: 0.08 },
    { east: -145, north: 124, up: 0.08 }
  ], GRAVEL.withAlpha(0.92));

  addPolygon(viewer, origin, [
    { east: -145, north: -124, up: 0.1 },
    { east: 145, north: -124, up: 0.1 },
    { east: 145, north: -82, up: 0.1 },
    { east: -145, north: -82, up: 0.1 }
  ], Color.fromCssColorString("#263238").withAlpha(0.46));
  addPolygon(viewer, origin, [
    { east: -145, north: 76, up: 0.1 },
    { east: 145, north: 76, up: 0.1 },
    { east: 145, north: 124, up: 0.1 },
    { east: -145, north: 124, up: 0.1 }
  ], Color.fromCssColorString("#2d3b40").withAlpha(0.42));

  for (let north = -120; north <= 120; north += 12) {
    addLine(viewer, origin, undefined, [
      { east: -142, north, up: 0.16 },
      { east: 142, north, up: 0.16 }
    ], Color.fromCssColorString("#566166").withAlpha(0.14), 1);
  }

  addPolygon(viewer, origin, [
    { east: -145, north: -31, up: 0.12 },
    { east: 145, north: -31, up: 0.12 },
    { east: 145, north: -16, up: 0.12 },
    { east: -145, north: -16, up: 0.12 }
  ], ROAD.withAlpha(0.84));
  addPolygon(viewer, origin, [
    { east: -145, north: 90, up: 0.12 },
    { east: 145, north: 90, up: 0.12 },
    { east: 145, north: 104, up: 0.12 },
    { east: -145, north: 104, up: 0.12 }
  ], ROAD.withAlpha(0.84));
  addRoadMarking(viewer, origin, -138, -23.5, 138, -23.5);
  addRoadMarking(viewer, origin, -138, 97, 138, 97);

  [-112, -76, -40, -4, 32, 68, 104, 136].forEach((east) =>
    addTrench(viewer, origin, east, -116, east, 110)
  );
  [-112, -68, -24, 24, 68, 112].forEach((north) => addTrench(viewer, origin, -136, north, 136, north));

  addFence(viewer, origin);
  addGateAndDrainage(viewer, origin);
}

function addRoadMarking(viewer: Viewer, origin: Matrix4, x1: number, y1: number, x2: number, y2: number) {
  addLine(viewer, origin, undefined, [
    { east: x1, north: y1, up: 0.23 },
    { east: x2, north: y2, up: 0.23 }
  ], Color.fromCssColorString("#cbd2d5").withAlpha(0.32), 1);
}

function addGateAndDrainage(viewer: Viewer, origin: Matrix4) {
  addBox(viewer, origin, undefined, "perimeter-fence", -22, -135, 1.6, {
    x: 18,
    y: 1.2,
    z: 3.2,
    color: STEEL.withAlpha(0.72)
  });
  addBox(viewer, origin, undefined, "perimeter-fence", 22, -135, 1.6, {
    x: 18,
    y: 1.2,
    z: 3.2,
    color: STEEL.withAlpha(0.72)
  });
  addLine(viewer, origin, "perimeter-fence", [
    { east: -142, north: -128, up: 0.18 },
    { east: 142, north: -128, up: 0.18 },
    { east: 142, north: 128, up: 0.18 },
    { east: -142, north: 128, up: 0.18 },
    { east: -142, north: -128, up: 0.18 }
  ], Color.fromCssColorString("#10191d").withAlpha(0.64), 3);
}

function addFence(viewer: Viewer, origin: Matrix4) {
  const corners = [
    { east: -154, north: -134, up: 2.4 },
    { east: 154, north: -134, up: 2.4 },
    { east: 154, north: 134, up: 2.4 },
    { east: -154, north: 134, up: 2.4 },
    { east: -154, north: -134, up: 2.4 }
  ];
  addLine(viewer, origin, "perimeter-fence", corners, STEEL.withAlpha(0.82), 2, "perimeter-fence");
  for (let east = -144; east <= 144; east += 24) {
    addCylinder(viewer, origin, undefined, "perimeter-fence", east, -134, 1.2, 2.4, 0.07, STEEL);
    addCylinder(viewer, origin, undefined, "perimeter-fence", east, 134, 1.2, 2.4, 0.07, STEEL);
  }
  for (let north = -110; north <= 110; north += 24) {
    addCylinder(viewer, origin, undefined, "perimeter-fence", -154, north, 1.2, 2.4, 0.07, STEEL);
    addCylinder(viewer, origin, undefined, "perimeter-fence", 154, north, 1.2, 2.4, 0.07, STEEL);
  }
}

function addTrench(viewer: Viewer, origin: Matrix4, x1: number, y1: number, x2: number, y2: number) {
  addLine(viewer, origin, undefined, [
    { east: x1, north: y1, up: 0.2 },
    { east: x2, north: y2, up: 0.2 }
  ], Color.fromCssColorString("#11191c").withAlpha(0.72), 4);
  addLine(viewer, origin, undefined, [
    { east: x1, north: y1, up: 0.28 },
    { east: x2, north: y2, up: 0.28 }
  ], Color.fromCssColorString("#5e686c").withAlpha(0.42), 1);
}

function addBusAssembly(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  label: string,
  voltage: VoltageLevel,
  x1: number,
  x2: number,
  north: number,
  height: number,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const offsets = voltage === "33kV" ? [-1.5, 0, 1.5] : [-2.6, 0, 2.6];
  let registered: Entity | undefined;
  addBusSupportRack(viewer, origin, assetId, x1, x2, north, height, voltage);
  offsets.forEach((offset, index) => {
    const entity = addLine(
      viewer,
      origin,
      assetId,
      [
        { east: x1, north: north + offset, up: height },
        { east: x2, north: north + offset, up: height }
      ],
      VOLTAGE_COLOR[voltage].withAlpha(index === 1 ? 0.96 : 0.78),
      index === 1 ? 2.5 : 1.5,
      index === 1 ? assetId : undefined
    );
    if (index === 1) registered = entity;
  });

  for (let east = x1 + 12; east < x2; east += voltage === "33kV" ? 18 : 24) {
    offsets.forEach((offset) =>
      addInsulatorStack(viewer, origin, assetId, east, north + offset, height - (voltage === "33kV" ? 4.2 : 6.2), voltage === "33kV" ? 3.8 : 5.8, voltage === "33kV" ? 0.18 : 0.27)
    );
  }

  if (registered) {
    entityMap.set(assetId, registered);
    markerMap.set(assetId, addMarker(viewer, origin, assetId, x2 + 8, north, height + 2));
  }
  addLabel(viewer, origin, assetId, label, x2 + 24, north, height + 2.5);
}

function addBusSupportRack(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  x1: number,
  x2: number,
  north: number,
  height: number,
  voltage: VoltageLevel
) {
  const spacing = voltage === "33kV" ? 18 : 24;
  const offsets = busPhaseOffsets(voltage);
  const postHeight = height - (voltage === "33kV" ? 1.3 : 1.8);
  for (let east = x1 + 12; east < x2; east += spacing) {
    offsets.forEach((offset) => {
      addBox(viewer, origin, undefined, assetId, east, north + offset, 0.16, {
        x: voltage === "33kV" ? 1.7 : 2.2,
        y: voltage === "33kV" ? 1.7 : 2.2,
        z: 0.32,
        color: CONCRETE.withAlpha(0.94)
      });
      addCylinder(viewer, origin, undefined, assetId, east, north + offset, postHeight / 2, postHeight, voltage === "33kV" ? 0.08 : 0.12, STEEL.withAlpha(0.9));
      addLine(viewer, origin, assetId, [
        { east: east - 0.8, north: north + offset, up: postHeight - 1.5 },
        { east: east + 0.8, north: north + offset, up: postHeight - 0.2 }
      ], STEEL.withAlpha(0.56), 0.8);
      addLine(viewer, origin, assetId, [
        { east: east + 0.8, north: north + offset, up: postHeight - 1.5 },
        { east: east - 0.8, north: north + offset, up: postHeight - 0.2 }
      ], STEEL.withAlpha(0.56), 0.8);
    });
  }
}

function addIncomingLineBay(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  label: string,
  east: number,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  addBayFoundation(viewer, origin, assetId, east, 75, 72, 18);
  addGantry(viewer, origin, east, 118, 22, 22, assetId);
  addThreePhaseRun(viewer, origin, assetId, east, 146, 20, east, 118, 22, "132kV", 2.2);
  addThreePhaseRun(viewer, origin, assetId, east, 118, 22, east, 82, 13.2, "132kV", 2.2);
  addBayConductorDrops(viewer, origin, assetId, east, [105, 94, 87, 78, 68, 58, 49], 13.2, "132kV");

  addLineTrap(viewer, origin, assetId, east, 105, "132kV");
  addInstrumentTransformer(viewer, origin, assetId, east, 94, "cvt", "132kV");
  addSurgeArresters(viewer, origin, assetId, east, 87, "132kV");
  addDisconnector(viewer, origin, assetId, east, 78, "132kV", true);
  addInstrumentTransformer(viewer, origin, assetId, east, 68, "ct", "132kV");
  addCircuitBreaker(viewer, origin, assetId, east, 58, "132kV");
  addDisconnector(viewer, origin, assetId, east, 49, "132kV", false);

  addBusTap(viewer, origin, assetId, east, 58, 12.6, east, 68, 13.2, "132kV", 2.2);
  addBusTap(viewer, origin, assetId, east, 58, 12.6, east, 48, 13.2, "132kV", 2.2);

  const core = addBox(viewer, origin, assetId, assetId, east, 75, 0.45, {
    x: 18,
    y: 78,
    z: 0.9,
    color: CONCRETE.withAlpha(0.98)
  });
  entityMap.set(assetId, core);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, east + 9, 82, 17.5));
  addLabel(viewer, origin, assetId, label, east, 129, 26);
}

function add132BusCoupler(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const assetId = "bay-132-bus-coupler";
  addBayFoundation(viewer, origin, assetId, 0, 58, 42, 18);
  addBusTap(viewer, origin, assetId, 0, 65, 13.2, 0, 68, 13.2, "132kV", 2);
  addBusTap(viewer, origin, assetId, 0, 51, 13.2, 0, 48, 13.2, "132kV", 2);
  addDisconnector(viewer, origin, assetId, 0, 65, "132kV", false);
  addInstrumentTransformer(viewer, origin, assetId, 0, 61, "ct", "132kV");
  addCircuitBreaker(viewer, origin, assetId, 0, 58, "132kV");
  addDisconnector(viewer, origin, assetId, 0, 51, "132kV", false);
  const core = addBox(viewer, origin, assetId, assetId, 0, 58, 0.45, { x: 18, y: 42, z: 0.9, color: CONCRETE });
  entityMap.set(assetId, core);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, 11, 58, 17.2));
  addLabel(viewer, origin, assetId, "132 kV Bus Coupler", 0, 35, 16);
}

function addTransformerBay(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  label: string,
  east: number,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  addBayFoundation(viewer, origin, assetId, east, 18, 82, 24);
  addBusTap(viewer, origin, assetId, east, 26, 12, east, 68, 13.2, "132kV", 2.2);
  addBusTap(viewer, origin, assetId, east, 26, 12, east, 48, 13.2, "132kV", 2.2);
  addDisconnector(viewer, origin, assetId, east, 49, "132kV", false);
  addInstrumentTransformer(viewer, origin, assetId, east, 39, "ct", "132kV");
  addCircuitBreaker(viewer, origin, assetId, east, 30, "132kV");
  addSurgeArresters(viewer, origin, assetId, east, 20, "132kV");
  addBayConductorDrops(viewer, origin, assetId, east, [49, 39, 30, 20], 12, "132kV");
  addThreePhaseRun(viewer, origin, assetId, east, 20, 12, east, -1.6, 12.4, "132kV", 2.2);

  addTransformer(viewer, origin, assetId, east, -10, label, entityMap, markerMap);
  addThreePhaseRun(viewer, origin, assetId, east, -18.4, 9.2, east, -52, 7.2, "33kV", 2.2);
  add33IncomerPanel(viewer, origin, assetId, east, -52);
  addBusTap(viewer, origin, assetId, east, -52, 7.2, east, -68, 7.2, "33kV", 2.2);
}

function addTransformer(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  north: number,
  label: string,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  addGroundShadow(viewer, origin, east, north, 46, 34, 0.34);
  addBox(viewer, origin, undefined, assetId, east, north, 0.7, { x: 42, y: 30, z: 1.4, color: CONCRETE });
  addBox(viewer, origin, undefined, assetId, east, north, 0.25, { x: 50, y: 38, z: 0.5, color: Color.fromCssColorString("#343c40") });
  const body = addBox(viewer, origin, assetId, assetId, east, north, 4.1, { x: 26, y: 17, z: 8.2, color: TRANSFORMER });
  addBundWall(viewer, origin, assetId, east, north);

  [-11, -6.5, -2, 2.5, 7, 11.5].forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north + 10.5, 4.8, {
      x: 1.5,
      y: 3,
      z: 7.4,
      color: RADIATOR
    });
    addBox(viewer, origin, undefined, assetId, east + offset, north - 10.5, 4.8, {
      x: 1.5,
      y: 3,
      z: 7.4,
      color: RADIATOR
    });
  });

  addCylinder(viewer, origin, undefined, assetId, east, north - 11.4, 10.4, 20, 1.5, TRANSFORMER, true);
  addBox(viewer, origin, undefined, assetId, east - 8, north - 12.9, 10.4, { x: 8.5, y: 0.6, z: 1.2, color: DARK_STEEL });
  addBox(viewer, origin, undefined, assetId, east + 8, north - 12.9, 10.4, { x: 8.5, y: 0.6, z: 1.2, color: DARK_STEEL });
  addLine(viewer, origin, assetId, [
    { east: east - 12.4, north: north + 8.4, up: 10.2 },
    { east: east - 12.4, north: north - 9.8, up: 10.2 },
    { east: east + 12.4, north: north - 9.8, up: 10.2 },
    { east: east + 12.4, north: north + 8.4, up: 10.2 }
  ], Color.fromCssColorString("#a8b3b8").withAlpha(0.72), 1.1);
  phaseOffsets("132kV").forEach((offset) => {
    addInsulatorStack(viewer, origin, assetId, east + offset, north + 8.4, 8.2, 4.2, 0.28);
  });
  phaseOffsets("33kV").forEach((offset) => {
    addInsulatorStack(viewer, origin, assetId, east + offset, north - 8.4, 6.4, 2.8, 0.18);
  });
  addBox(viewer, origin, undefined, assetId, east + 18.2, north, 3.2, { x: 3.2, y: 10.5, z: 6.4, color: DARK_STEEL });
  addBox(viewer, origin, undefined, assetId, east + (assetId === "ptr-1" ? 27 : -27), north, 5.2, {
    x: 1.2,
    y: 34,
    z: 10.4,
    color: Color.fromCssColorString("#bfc7cb").withAlpha(0.78)
  });
  entityMap.set(assetId, body);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, east + 18, north + 8, 13));
  addLabel(viewer, origin, assetId, label, east, north + 20, 13.5);
}

function addFireProtectionSystem(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const assetId = "fire-detection";
  addGroundShadow(viewer, origin, 0, -10, 4.4, 47, 0.28);
  const firewall = addBox(viewer, origin, assetId, assetId, 0, -10, 4.5, {
    x: 1.8,
    y: 44,
    z: 9,
    color: Color.fromCssColorString("#b3b7b9").withAlpha(0.94)
  });

  [-42, 42].forEach((east) => {
    addLine(viewer, origin, assetId, [
      { east: east - 24, north: -29, up: 1.1 },
      { east: east + 24, north: -29, up: 1.1 },
      { east: east + 24, north: 9, up: 1.1 },
      { east: east - 24, north: 9, up: 1.1 },
      { east: east - 24, north: -29, up: 1.1 }
    ], RED.withAlpha(0.64), 1.1);
    [-20, 20].forEach((offset) => {
      addCylinder(viewer, origin, undefined, assetId, east + offset, 9, 1.4, 2.8, 0.12, RED.withAlpha(0.78));
      addBox(viewer, origin, undefined, assetId, east + offset, 9, 2.9, {
        x: 1.8,
        y: 0.8,
        z: 0.55,
        color: RED.withAlpha(0.82)
      });
    });
  });

  entityMap.set(assetId, firewall);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, 4, 12, 11));
  addLabel(viewer, origin, assetId, "Transformer Fire Wall & Hydrants", 0, 15, 12.5);
}

function addBundWall(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number) {
  const wall = Color.fromCssColorString("#505a5d").withAlpha(0.92);
  addBox(viewer, origin, undefined, assetId, east, north + 19.6, 0.9, { x: 50, y: 1.2, z: 1.8, color: wall });
  addBox(viewer, origin, undefined, assetId, east, north - 19.6, 0.9, { x: 50, y: 1.2, z: 1.8, color: wall });
  addBox(viewer, origin, undefined, assetId, east - 25, north, 0.9, { x: 1.2, y: 39.2, z: 1.8, color: wall });
  addBox(viewer, origin, undefined, assetId, east + 25, north, 0.9, { x: 1.2, y: 39.2, z: 1.8, color: wall });
}

function add33IncomerPanel(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number) {
  [-2.4, 0, 2.4].forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north, 2.2, { x: 2.1, y: 3.6, z: 4.4, color: DARK_STEEL });
    addInsulatorStack(viewer, origin, assetId, east + offset, north + 4, 3.4, 2.3, 0.14);
  });
}

function add33BusCoupler(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const assetId = "bay-33-bus-coupler";
  addBayFoundation(viewer, origin, assetId, 0, -68, 24, 16);
  addBusSectionJumper(viewer, origin, assetId, -7, 7, -68, 7.2, "33kV", 2);
  addBox(viewer, origin, undefined, assetId, 0, -76, 2.3, { x: 7.5, y: 5.2, z: 4.6, color: DARK_STEEL });
  addDisconnector(viewer, origin, assetId, 0, -70, "33kV", false);
  const core = addBox(viewer, origin, assetId, assetId, 0, -76, 0.45, { x: 16, y: 24, z: 0.9, color: CONCRETE });
  entityMap.set(assetId, core);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, 10, -76, 11));
  addLabel(viewer, origin, assetId, "33 kV Bus Coupler", 0, -86, 10.5);
}

function add33FeederBay(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  label: string,
  east: number,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  addBayFoundation(viewer, origin, assetId, east, -96, 58, 12);
  addBusTap(viewer, origin, assetId, east, -86, 5.8, east, -68, 7.2, "33kV", 2.2);
  addBayConductorDrops(viewer, origin, assetId, east, [-86, -96, -106], 5.8, "33kV");
  addThreePhaseRun(viewer, origin, assetId, east, -86, 5.8, east, -118, 5.8, "33kV", 2.2);
  addBox(viewer, origin, undefined, assetId, east, -86, 2.35, { x: 8.2, y: 5.4, z: 4.7, color: DARK_STEEL });
  addInstrumentTransformer(viewer, origin, assetId, east, -96, "ct", "33kV");
  addSurgeArresters(viewer, origin, assetId, east, -106, "33kV");
  addGantry(viewer, origin, east, -122, 9, 9, assetId);
  const core = addBox(viewer, origin, assetId, assetId, east, -98, 0.45, { x: 12, y: 58, z: 0.9, color: CONCRETE });
  entityMap.set(assetId, core);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, east + 6, -93, 10.5));
  addLabel(viewer, origin, assetId, label, east, -126, 10.5);
}

function addCapacitorBank(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const assetId = "cap-bank-33-1";
  addBayFoundation(viewer, origin, assetId, 126, -52, 38, 28);
  addBusTap(viewer, origin, assetId, 126, -52, 5.8, 108, -68, 7.2, "33kV", 2.2);
  [-6, 0, 6].forEach((eastOffset) => {
    [-5, 5].forEach((northOffset) => {
      addCylinder(viewer, origin, undefined, assetId, 126 + eastOffset, -52 + northOffset, 1.8, 3.6, 0.65, Color.fromCssColorString("#bac8cd"));
      addInsulatorStack(viewer, origin, assetId, 126 + eastOffset, -52 + northOffset, 3.7, 2, 0.14);
    });
  });
  addBox(viewer, origin, undefined, assetId, 126, -37, 2.2, { x: 17, y: 3.4, z: 4.4, color: DARK_STEEL });
  const core = addBox(viewer, origin, assetId, assetId, 126, -52, 0.45, { x: 28, y: 38, z: 0.9, color: CONCRETE });
  entityMap.set(assetId, core);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, 139, -46, 10));
  addLabel(viewer, origin, assetId, "33 kV Capacitor Bank", 126, -24, 9.6);
}

function addControlBuilding(
  viewer: Viewer,
  origin: Matrix4,
  entityMap: Map<string, Entity>,
  markerMap: Map<string, Entity>
) {
  const assetId = "control-building";
  addGroundShadow(viewer, origin, -126, -34, 40, 28, 0.3);
  const body = addBox(viewer, origin, assetId, assetId, -126, -34, 4.3, { x: 36, y: 23, z: 8.6, color: BUILDING });
  addBox(viewer, origin, undefined, assetId, -126, -34, 9.15, { x: 39, y: 26, z: 1.1, color: Color.fromCssColorString("#88949b") });
  [-137, -126, -115].forEach((east) =>
    addBox(viewer, origin, undefined, assetId, east, -22.2, 4.7, { x: 6, y: 0.5, z: 3, color: GLASS.withAlpha(0.96) })
  );
  addBox(viewer, origin, "battery-system", "battery-system", -138, -56, 1.5, { x: 12, y: 6, z: 3, color: DARK_STEEL });
  addCableTray(viewer, origin, assetId);
  entityMap.set(assetId, body);
  markerMap.set(assetId, addMarker(viewer, origin, assetId, -108, -24, 11.5));
  addLabel(viewer, origin, assetId, "Control & Relay Building", -126, -16, 12);
}

function addCableTray(viewer: Viewer, origin: Matrix4, assetId: string) {
  addLine(viewer, origin, assetId, [
    { east: -108, north: -34, up: 1.1 },
    { east: -86, north: -24, up: 1.1 },
    { east: -44, north: -24, up: 1.1 },
    { east: -10, north: 18, up: 1.1 },
    { east: 72, north: 36, up: 1.1 }
  ], Color.fromCssColorString("#a4adb2").withAlpha(0.54), 2.1);
  addLine(viewer, origin, assetId, [
    { east: -107, north: -36, up: 1.1 },
    { east: -84, north: -26, up: 1.1 },
    { east: -42, north: -26, up: 1.1 },
    { east: -8, north: 16, up: 1.1 },
    { east: 74, north: 34, up: 1.1 }
  ], Color.fromCssColorString("#606a70").withAlpha(0.7), 1.2);
}

function addLightingAndMasts(viewer: Viewer, origin: Matrix4) {
  [
    [-136, 114],
    [136, 114],
    [-136, -114],
    [136, -114],
    [0, 116],
    [0, -122]
  ].forEach(([east, north]) => {
    addCylinder(viewer, origin, undefined, undefined, east, north, 8, 16, 0.12, STEEL);
    addBox(viewer, origin, undefined, undefined, east, north, 16.4, { x: 3.2, y: 1.2, z: 0.8, color: Color.fromCssColorString("#f2f4d8") });
  });
}

function addBayFoundation(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number, length: number, width: number) {
  addGroundShadow(viewer, origin, east + 0.7, north - 0.6, width + 2.8, length + 2.8, 0.28);
  addBox(viewer, origin, undefined, assetId, east, north, 0.18, {
    x: width,
    y: length,
    z: 0.36,
    color: Color.fromCssColorString("#747d81").withAlpha(0.92)
  });
}

function addGroundShadow(viewer: Viewer, origin: Matrix4, east: number, north: number, width: number, length: number, alpha: number) {
  addBox(viewer, origin, undefined, undefined, east, north, 0.05, {
    x: width,
    y: length,
    z: 0.04,
    color: CONTACT_SHADOW.withAlpha(alpha)
  });
}

function addGantry(viewer: Viewer, origin: Matrix4, east: number, north: number, height: number, span: number, assetId?: string) {
  [-span / 2, span / 2].forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north, 0.18, { x: 2.2, y: 2.2, z: 0.36, color: CONCRETE.withAlpha(0.94) });
    addCylinder(viewer, origin, undefined, assetId, east + offset, north, height / 2, height, 0.18, STEEL);
    addCylinder(viewer, origin, undefined, assetId, east + offset + (offset < 0 ? 0.9 : -0.9), north, height / 2, height, 0.1, STEEL.withAlpha(0.86));
    addLine(viewer, origin, assetId, [
      { east: east + offset, north, up: height * 0.72 },
      { east, north, up: height }
    ], STEEL.withAlpha(0.7), 1);
    addLine(viewer, origin, assetId, [
      { east: east + offset, north, up: height * 0.18 },
      { east: east + offset + (offset < 0 ? 0.9 : -0.9), north, up: height * 0.38 },
      { east: east + offset, north, up: height * 0.58 },
      { east: east + offset + (offset < 0 ? 0.9 : -0.9), north, up: height * 0.78 }
    ], STEEL.withAlpha(0.54), 0.8);
  });
  addLine(viewer, origin, assetId, [
    { east: east - span / 2, north, up: height },
    { east: east + span / 2, north, up: height }
  ], STEEL.withAlpha(0.82), 3);
  addLine(viewer, origin, assetId, [
    { east: east - span / 2, north, up: height - 1.4 },
    { east: east + span / 2, north, up: height - 1.4 }
  ], STEEL.withAlpha(0.62), 1.4);
}

function addLineTrap(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number, voltage: VoltageLevel) {
  phaseOffsets(voltage).forEach((offset) => {
    addCylinder(viewer, origin, undefined, assetId, east + offset, north, 8.7, 3.4, 0.5, Color.fromCssColorString("#c8d0d3"));
    addInsulatorStack(viewer, origin, assetId, east + offset, north, 4.8, 3.2, 0.2);
  });
}

function addInstrumentTransformer(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  north: number,
  kind: "ct" | "cvt",
  voltage: VoltageLevel
) {
  const radius = voltage === "33kV" ? 0.2 : 0.27;
  phaseOffsets(voltage).forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north, 1.15, { x: 1.7, y: 1.7, z: 2.3, color: DARK_STEEL });
    addInsulatorStack(viewer, origin, assetId, east + offset, north, 2.4, kind === "cvt" ? 4.6 : 3.4, radius);
    addCylinder(viewer, origin, undefined, assetId, east + offset, north, kind === "cvt" ? 7.2 : 5.7, 1.5, voltage === "33kV" ? 0.42 : 0.58, Color.fromCssColorString("#cfd6d9"));
  });
}

function addSurgeArresters(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number, voltage: VoltageLevel) {
  phaseOffsets(voltage).forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north, 0.7, { x: 1.4, y: 1.4, z: 1.4, color: DARK_STEEL });
    for (let index = 0; index < (voltage === "33kV" ? 5 : 8); index += 1) {
      addCylinder(viewer, origin, undefined, assetId, east + offset, north, 1.5 + index * 0.42, 0.18, voltage === "33kV" ? 0.18 : 0.22, Color.fromCssColorString("#a7554a"));
    }
  });
}

function addCircuitBreaker(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number, voltage: VoltageLevel) {
  const height = voltage === "33kV" ? 3.2 : 5.4;
  phaseOffsets(voltage).forEach((offset) => {
    addBox(viewer, origin, undefined, assetId, east + offset, north, 1.1, { x: 2, y: 1.8, z: 2.2, color: DARK_STEEL });
    addInsulatorStack(viewer, origin, assetId, east + offset, north - 1.2, 2.2, height, voltage === "33kV" ? 0.16 : 0.24);
    addInsulatorStack(viewer, origin, assetId, east + offset, north + 1.2, 2.2, height, voltage === "33kV" ? 0.16 : 0.24);
    addCylinder(viewer, origin, undefined, assetId, east + offset, north, voltage === "33kV" ? 4.8 : 7.8, voltage === "33kV" ? 2.3 : 3.6, voltage === "33kV" ? 0.28 : 0.4, Color.fromCssColorString("#d1d8db"), true);
  });
  addBox(viewer, origin, undefined, assetId, east + (voltage === "33kV" ? 4.8 : 7.2), north, 1.7, {
    x: 2.6,
    y: 4.2,
    z: 3.4,
    color: Color.fromCssColorString("#d6dde1")
  });
}

function addDisconnector(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  north: number,
  voltage: VoltageLevel,
  withEarthSwitch: boolean
) {
  phaseOffsets(voltage).forEach((offset) => {
    addInsulatorStack(viewer, origin, assetId, east + offset - 1.2, north, voltage === "33kV" ? 2.2 : 3.2, voltage === "33kV" ? 2.6 : 4.2, voltage === "33kV" ? 0.15 : 0.22);
    addInsulatorStack(viewer, origin, assetId, east + offset + 1.2, north, voltage === "33kV" ? 2.2 : 3.2, voltage === "33kV" ? 2.6 : 4.2, voltage === "33kV" ? 0.15 : 0.22);
    addLine(viewer, origin, assetId, [
      { east: east + offset - 1.4, north, up: voltage === "33kV" ? 5.2 : 7.4 },
      { east: east + offset + 1.5, north: north + 0.8, up: voltage === "33kV" ? 5.4 : 7.7 }
    ], Color.fromCssColorString("#edf5f8").withAlpha(0.96), 2);
    if (withEarthSwitch) {
      addLine(viewer, origin, assetId, [
        { east: east + offset + 1.5, north: north + 0.8, up: voltage === "33kV" ? 5.4 : 7.7 },
        { east: east + offset + 2.1, north: north + 2.3, up: 1 }
      ], STEEL.withAlpha(0.8), 1);
    }
  });
}

function addBayConductorDrops(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  equipmentNorths: number[],
  conductorUp: number,
  voltage: VoltageLevel
) {
  const color = VOLTAGE_COLOR[voltage].withAlpha(0.82);
  equipmentNorths.forEach((north) => {
    phaseOffsets(voltage).forEach((offset) => {
      const terminalUp = equipmentTerminalUp(voltage);
      addTerminalStub(viewer, origin, assetId, east + offset, north, terminalUp, voltage);
      addLine(viewer, origin, assetId, [
        { east: east + offset, north, up: conductorUp },
        { east: east + offset, north, up: terminalUp }
      ], color, voltage === "33kV" ? 1.15 : 1.35);
    });
  });
}

function equipmentTerminalUp(voltage: VoltageLevel) {
  return voltage === "33kV" ? 5.7 : 8.4;
}

function addBusTap(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  equipmentEast: number,
  equipmentNorth: number,
  equipmentUp: number,
  busEast: number,
  busNorth: number,
  busUp: number,
  voltage: VoltageLevel,
  width: number
) {
  const equipmentOffsets = phaseOffsets(voltage);
  const busOffsets = busPhaseOffsets(voltage);
  const color = conductorColor(voltage);

  equipmentOffsets.forEach((equipmentOffset, index) => {
    const equipmentPoint = {
      east: equipmentEast + equipmentOffset,
      north: equipmentNorth,
      up: equipmentUp
    };
    const busPoint = {
      east: busEast + equipmentOffset,
      north: busNorth + busOffsets[index],
      up: busUp
    };
    const jumperUp = Math.max(equipmentUp, busUp) + (voltage === "33kV" ? 0.45 : 0.7);

    addTerminalStub(viewer, origin, assetId, equipmentPoint.east, equipmentPoint.north, equipmentPoint.up, voltage);
    addTerminalStub(viewer, origin, assetId, busPoint.east, busPoint.north, busPoint.up, voltage);
    addLine(viewer, origin, assetId, [
      equipmentPoint,
      { east: equipmentPoint.east, north: equipmentPoint.north, up: jumperUp },
      { east: equipmentPoint.east, north: busPoint.north, up: jumperUp },
      { east: busPoint.east, north: busPoint.north, up: jumperUp },
      busPoint
    ], color.withAlpha(index === 1 ? 0.95 : 0.72), width);
  });
}

function addBusSectionJumper(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  x1: number,
  x2: number,
  north: number,
  up: number,
  voltage: VoltageLevel,
  width: number
) {
  busPhaseOffsets(voltage).forEach((offset, index) => {
    addTerminalStub(viewer, origin, assetId, x1, north + offset, up, voltage);
    addTerminalStub(viewer, origin, assetId, x2, north + offset, up, voltage);
    addLine(viewer, origin, assetId, [
      { east: x1, north: north + offset, up },
      { east: x2, north: north + offset, up }
    ], conductorColor(voltage).withAlpha(index === 1 ? 0.95 : 0.72), width);
  });
}

function addTerminalStub(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  north: number,
  up: number,
  voltage: VoltageLevel
) {
  addCylinder(viewer, origin, undefined, assetId, east, north, up - 0.16, 0.32, voltage === "33kV" ? 0.14 : 0.2, STEEL);
  addTerminalNode(viewer, origin, assetId, east, north, up, voltage);
}

function addTerminalNode(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  east: number,
  north: number,
  up: number,
  voltage: VoltageLevel
) {
  const radius = voltage === "33kV" ? 0.23 : 0.32;
  viewer.entities.add({
    properties: { assetId },
    position: toWorld(origin, east, north, up),
    ellipsoid: {
      radii: new Cartesian3(radius, radius, radius),
      material: conductorColor(voltage).withAlpha(0.92)
    }
  });
}

function addThreePhaseRun(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  voltage: VoltageLevel,
  width: number
) {
  const offsets = phaseOffsets(voltage);
  offsets.forEach((offset, index) => {
    const mostlyNorthSouth = Math.abs(y2 - y1) >= Math.abs(x2 - x1);
    const from = mostlyNorthSouth
      ? { east: x1 + offset, north: y1, up: z1 }
      : { east: x1, north: y1 + offset, up: z1 };
    const to = mostlyNorthSouth
      ? { east: x2 + offset, north: y2, up: z2 }
      : { east: x2, north: y2 + offset, up: z2 };
    const mid = {
      east: (from.east + to.east) / 2,
      north: (from.north + to.north) / 2,
      up: Math.min(from.up, to.up) - (voltage === "33kV" ? 0.2 : 0.45)
    };
    addLine(viewer, origin, assetId, [from, mid, to], conductorColor(voltage).withAlpha(index === 1 ? 0.95 : 0.72), width);
  });
}

function conductorColor(voltage: VoltageLevel) {
  if (voltage === "132kV") return ROUTE_HV;
  if (voltage === "33kV") return ROUTE_LV;
  return COPPER;
}

function phaseOffsets(voltage: VoltageLevel) {
  return voltage === "33kV" ? [-1.9, 0, 1.9] : [-3.4, 0, 3.4];
}

function busPhaseOffsets(voltage: VoltageLevel) {
  return voltage === "33kV" ? [-1.5, 0, 1.5] : [-2.6, 0, 2.6];
}

function addInsulatorStack(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string | undefined,
  east: number,
  north: number,
  up: number,
  height: number,
  radius: number
) {
  addCylinder(viewer, origin, undefined, assetId, east, north, up + height / 2, height, radius * 0.28, STEEL.withAlpha(0.76));
  for (let index = 0; index < Math.max(3, Math.round(height / 0.54)); index += 1) {
    addCylinder(viewer, origin, undefined, assetId, east, north, up + index * 0.52, 0.1, radius, PORCELAIN.withAlpha(0.98));
  }
}

function addMarker(viewer: Viewer, origin: Matrix4, assetId: string, east: number, north: number, up: number) {
  return viewer.entities.add({
    id: `${assetId}-status`,
    properties: { assetId },
    position: toWorld(origin, east, north, up),
    point: {
      pixelSize: 9,
      color: GREEN,
      outlineColor: Color.WHITE.withAlpha(0.86),
      outlineWidth: 1,
      scaleByDistance: new NearFarScalar(70, 1.15, 680, 0.38)
    }
  });
}

function addLabel(viewer: Viewer, origin: Matrix4, assetId: string | undefined, text: string, east: number, north: number, up: number) {
  viewer.entities.add({
    id: `${assetId ?? text}-label`,
    properties: assetId ? { assetId } : undefined,
    position: toWorld(origin, east, north, up),
    label: {
      text,
      font: "600 12px Inter, sans-serif",
      fillColor: Color.WHITE,
      showBackground: true,
      backgroundColor: Color.fromCssColorString("#07131f").withAlpha(0.78),
      pixelOffset: new Cartesian2(0, -12),
      scaleByDistance: new NearFarScalar(85, 1, 620, 0.2),
      style: LabelStyle.FILL_AND_OUTLINE,
      verticalOrigin: VerticalOrigin.BOTTOM,
      horizontalOrigin: HorizontalOrigin.CENTER
    }
  });
}

function addZoneLabel(viewer: Viewer, origin: Matrix4, text: string, east: number, north: number, up: number, voltage: VoltageLevel) {
  viewer.entities.add({
    id: `${text}-label`,
    position: toWorld(origin, east, north, up),
    label: {
      text,
      font: "700 14px Inter, sans-serif",
      fillColor: Color.WHITE,
      showBackground: true,
      backgroundColor: VOLTAGE_COLOR[voltage].withAlpha(0.28),
      pixelOffset: new Cartesian2(0, -8),
      scaleByDistance: new NearFarScalar(90, 1, 700, 0.36),
      style: LabelStyle.FILL_AND_OUTLINE
    }
  });
}

function addPolygon(viewer: Viewer, origin: Matrix4, points: LocalPoint[], color: Color) {
  return viewer.entities.add({
    polygon: {
      hierarchy: new PolygonHierarchy(points.map((point) => toWorld(origin, point.east, point.north, point.up))),
      perPositionHeight: true,
      material: color,
      outline: false
    }
  });
}

function addBox(
  viewer: Viewer,
  origin: Matrix4,
  id: string | undefined,
  assetId: string | undefined,
  east: number,
  north: number,
  up: number,
  options: { x: number; y: number; z: number; color: Color; headingDeg?: number }
) {
  const position = toWorld(origin, east, north, up);
  return viewer.entities.add({
    id,
    properties: assetId ? { assetId } : undefined,
    position,
    orientation: Transforms.headingPitchRollQuaternion(position, new HeadingPitchRoll(CesiumMath.toRadians(options.headingDeg ?? 0), 0, 0)),
    box: {
      dimensions: new Cartesian3(options.x, options.y, options.z),
      material: options.color,
      outline: false
    }
  });
}

function addCylinder(
  viewer: Viewer,
  origin: Matrix4,
  id: string | undefined,
  assetId: string | undefined,
  east: number,
  north: number,
  up: number,
  length: number,
  radius: number,
  color: Color,
  horizontal = false
) {
  const position = toWorld(origin, east, north, up);
  return viewer.entities.add({
    id,
    properties: assetId ? { assetId } : undefined,
    position,
    orientation: horizontal
      ? Transforms.headingPitchRollQuaternion(position, new HeadingPitchRoll(CesiumMath.toRadians(90), CesiumMath.toRadians(90), 0))
      : undefined,
    cylinder: {
      length,
      topRadius: radius,
      bottomRadius: radius,
      material: color
    }
  });
}

function addLine(
  viewer: Viewer,
  origin: Matrix4,
  assetId: string | undefined,
  points: LocalPoint[],
  color: Color,
  width: number,
  id?: string
) {
  const electricalLine = Boolean(assetId && isElectricalConductorColor(color));
  return viewer.entities.add({
    id,
    properties: assetId ? {
      assetId,
      baseWidth: width,
      baseRed: color.red,
      baseGreen: color.green,
      baseBlue: color.blue,
      baseAlpha: color.alpha,
      electricalLine
    } : undefined,
    position: toWorld(origin, average(points, "east"), average(points, "north"), average(points, "up")),
    polyline: {
      positions: points.map((point) => toWorld(origin, point.east, point.north, point.up)),
      width,
      material: color
    }
  });
}

function isElectricalConductorColor(color: Color) {
  return [
    ROUTE_HV,
    ROUTE_LV,
    COPPER,
    VOLTAGE_COLOR["132kV"],
    VOLTAGE_COLOR["33kV"],
    VOLTAGE_COLOR["220kV"],
    VOLTAGE_COLOR["400kV"]
  ].some((candidate) => colorDistance(color, candidate) < 0.1);
}

function colorDistance(a: Color, b: Color) {
  return Math.abs(a.red - b.red) + Math.abs(a.green - b.green) + Math.abs(a.blue - b.blue);
}

function applySelection(entity: Entity, selected: boolean) {
  if (entity.box) {
    entity.box.material = new ColorMaterialProperty(materialColor(entity).withAlpha(selected ? 1 : 0.98));
  }
  if (entity.polyline) {
    entity.polyline.width = new ConstantProperty(selected ? 5 : entity.id?.toString().includes("bus") ? 2.5 : 1.8);
  }
}

function applyRouteSelection(entity: Entity, selectedAssetId: string, currentTime: JulianDateLike) {
  if (!entity.polyline || !entity.properties) return;
  const assetId = entity.properties.assetId?.getValue(currentTime) as string | undefined;
  const electricalLine = entity.properties.electricalLine?.getValue(currentTime) as boolean | undefined;
  if (!assetId || !electricalLine) return;

  const baseWidth = (entity.properties.baseWidth?.getValue(currentTime) as number | undefined) ?? 1.5;
  const baseColor = new Color(
    (entity.properties.baseRed?.getValue(currentTime) as number | undefined) ?? 1,
    (entity.properties.baseGreen?.getValue(currentTime) as number | undefined) ?? 1,
    (entity.properties.baseBlue?.getValue(currentTime) as number | undefined) ?? 1,
    (entity.properties.baseAlpha?.getValue(currentTime) as number | undefined) ?? 0.86
  );
  const selected = assetId === selectedAssetId;
  entity.polyline.width = new ConstantProperty(selected ? Math.max(3.6, baseWidth * 2.35) : baseWidth);
  entity.polyline.material = new ColorMaterialProperty(selected ? brightenColor(baseColor, 0.34).withAlpha(1) : baseColor);
}

type JulianDateLike = Parameters<NonNullable<Entity["properties"]>["getValue"]>[0];

function brightenColor(color: Color, amount: number) {
  return new Color(
    Math.min(1, color.red + amount),
    Math.min(1, color.green + amount),
    Math.min(1, color.blue + amount),
    color.alpha
  );
}

function materialColor(entity: Entity) {
  const id = entity.id.toString();
  if (id.includes("ptr")) return TRANSFORMER;
  if (id.includes("control")) return BUILDING;
  if (entity.polyline && (id.includes("bus") || id.includes("line"))) return VOLTAGE_COLOR[id.includes("33") ? "33kV" : "132kV"];
  return CONCRETE;
}

function applyMarker(marker: Entity, sample: TelemetrySample | undefined, selected: boolean) {
  if (!marker.point) return;
  marker.point.color = new ConstantProperty(sample ? colorForSample(sample) : GREEN);
  marker.point.pixelSize = new ConstantProperty(selected ? 16 : 9);
  marker.point.outlineWidth = new ConstantProperty(selected ? 3 : 1);
}

function colorForSample(sample: TelemetrySample) {
  if (sample.alarmSeverity === "critical" || sample.healthStatus === "critical") return RED;
  if (sample.interlockState === "bypassed" || sample.isolatorState === "intermediate") return RED;
  if (sample.interlockState === "blocked" || sample.isolatorState !== "closed" || sample.breakerState !== "closed") return AMBER;
  if (sample.alarmSeverity === "medium" || sample.healthStatus === "warning") return AMBER;
  if (sample.alarmSeverity === "low" || sample.healthStatus === "watch") return Color.fromCssColorString("#f3d15b");
  return GREEN;
}

function average(points: LocalPoint[], key: keyof LocalPoint) {
  return points.reduce((sum, point) => sum + point[key], 0) / points.length;
}

function toWorld(origin: Matrix4, east: number, north: number, up: number) {
  return Matrix4.multiplyByPoint(origin, new Cartesian3(east, north, up), new Cartesian3());
}

function focusSubstation(viewer: Viewer, origin: Matrix4) {
  viewer.camera.flyTo({
    destination: toWorld(origin, -8, -232, 138),
    orientation: {
      heading: CesiumMath.toRadians(4),
      pitch: CesiumMath.toRadians(-30),
      roll: 0
    },
    duration: 0
  });
}

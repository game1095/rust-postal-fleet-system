import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Edit3,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../api";
import { swal } from "../utils/swal";
import { addProvinceLabelMarkers, createDioramaMapStyle } from "../map/dioramaStyle";
import type { AuthUser, PostOffice } from "../types";
import { parseGoogleMapsCoords } from "../utils/contractCalc";

interface Props {
  user: AuthUser;
}

const PAGE_SIZE = 10;

export function PostOfficesPage({ user }: Props) {
  const canEdit = user.role === "ADMIN" || user.role === "OPERATOR";

  const [offices, setOffices] = useState<PostOffice[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Form state
  const [formOpen, setFormOpen] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [officeCode, setOfficeCode] = useState("");
  const [name, setName] = useState("");
  const [latitude, setLatitude] = useState("16.8211");
  const [longitude, setLongitude] = useState("100.2659");
  const [gmapsPaste, setGmapsPaste] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOffice, setConfirmDeleteOffice] = useState<PostOffice | null>(null);
  const [deletingOffice, setDeletingOffice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pinMarkerRef = useRef<maplibregl.Marker | null>(null);
  const officeMarkersRef = useRef<maplibregl.Marker[]>([]);

  const fetchOffices = async (q = search) => {
    setLoading(true);
    try {
      const list = await api.listPostOffices(q);
      setOffices(list);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
    const timer = setTimeout(() => {
      fetchOffices(search);
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(offices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOffices = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return offices.slice(start, start + PAGE_SIZE);
  }, [offices, safePage]);

  const pageNumbers = useMemo(() => {
    const pages: (number | "...")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push("...");
      const start = Math.max(2, safePage - 1);
      const end = Math.min(totalPages - 1, safePage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safePage < totalPages - 2) pages.push("...");
      pages.push(totalPages);
    }
    return pages;
  }, [totalPages, safePage]);

  // Initialize clean 2D MapLibre map on right half
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: createDioramaMapStyle(),
      center: [99.95, 16.35],
      zoom: 7.2,
      pitch: 0,
      bearing: 0,
      maxBounds: [
        [93.0, 12.0],
        [106.0, 21.0],
      ],
    });
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("po-list", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "po-circles",
        type: "circle",
        source: "po-list",
        paint: {
          "circle-radius": 6.5,
          "circle-color": "#C8102E",
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 2,
        },
      });

      addProvinceLabelMarkers(map);

      map.on("click", (e) => {
        const hit = map.queryRenderedFeatures(e.point, {
          layers: ["po-circles"],
        });
        if (hit.length > 0) {
          const props = hit[0].properties as {
            office_code?: string;
            name?: string;
          };
          const coords =
            hit[0].geometry.type === "Point"
              ? (hit[0].geometry.coordinates as [number, number])
              : null;
          if (coords) {
            map.flyTo({ center: coords, zoom: Math.max(map.getZoom(), 10.5), duration: 500 });
          }
          if (props?.office_code || props?.name) {
            setNotice(`ที่ทำการ: ${props.office_code ?? ""} ${props.name ?? ""}`.trim());
          }
          return;
        }
        const lat = Number(e.lngLat.lat.toFixed(6));
        const lng = Number(e.lngLat.lng.toFixed(6));
        setLatitude(String(lat));
        setLongitude(String(lng));
        setFormOpen(true);
        setNotice(`ปักหมุดพิกัดจากแผนที่แล้ว: ${lat}, ${lng}`);
      });

      map.on("mouseenter", "po-circles", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "po-circles", () => {
        map.getCanvas().style.cursor = "crosshair";
      });
      map.getCanvas().style.cursor = "crosshair";
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync office GeoJSON & form draft pin onto 2D map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const update = () => {
      const src = map.getSource("po-list") as GeoJSONSource | undefined;
      if (src) {
        src.setData({
          type: "FeatureCollection",
          features: offices.map((o) => ({
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: [o.longitude, o.latitude],
            },
            properties: {
              id: o.id,
              office_code: o.office_code,
              name: o.name,
            },
          })),
        });
      }
      officeMarkersRef.current.forEach((m) => m.remove());
      officeMarkersRef.current = offices.map((o) => {
        const el = document.createElement("div");
        el.textContent = `${o.office_code} ${o.name}`;
        el.style.pointerEvents = "none";
        el.style.fontFamily = "var(--font-thai)";
        el.style.fontSize = "11px";
        el.style.fontWeight = "600";
        el.style.color = "#18181B";
        el.style.background = "rgba(255, 255, 255, 0.9)";
        el.style.border = "1px solid #D6D3CE";
        el.style.padding = "1px 5px";
        el.style.borderRadius = "2px";
        el.style.whiteSpace = "nowrap";
        return new maplibregl.Marker({ element: el, anchor: "top", offset: [0, 10] })
          .setLngLat([o.longitude, o.latitude])
          .addTo(map);
      });
    };

    if (map.isStyleLoaded()) {
      update();
    } else {
      map.once("load", update);
    }
  }, [offices]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    if (!pinMarkerRef.current) {
      const el = document.createElement("div");
      el.style.width = "16px";
      el.style.height = "16px";
      el.style.borderRadius = "50%";
      el.style.background = "#18181B";
      el.style.border = "3px solid #F5B700";
      pinMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([lng, lat])
        .addTo(map);
    } else {
      pinMarkerRef.current.setLngLat([lng, lat]);
    }
  }, [latitude, longitude]);

  const resetForm = () => {
    setEditingId(null);
    setOfficeCode("");
    setName("");
    setLatitude("16.8211");
    setLongitude("100.2659");
    setGmapsPaste("");
    setError(null);
  };

  const handleGmapsPaste = (val: string) => {
    setGmapsPaste(val);
    const parsed = parseGoogleMapsCoords(val);
    if (parsed) {
      setLatitude(String(parsed.latitude));
      setLongitude(String(parsed.longitude));
      setNotice(
        `แยกพิกัดจาก Google Maps สำเร็จ: ${parsed.latitude}, ${parsed.longitude}`
      );
      mapRef.current?.flyTo({
        center: [parsed.longitude, parsed.latitude],
        zoom: 10,
        duration: 600,
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const payload = {
        office_code: officeCode.trim(),
        name: name.trim(),
        latitude: Number(latitude),
        longitude: Number(longitude),
      };
      if (editingId) {
        await api.updatePostOffice(editingId, payload);
        setNotice("อัปเดตข้อมูลที่ทำการไปรษณีย์เรียบร้อย");
        swal.toast({
          icon: "success",
          title: "อัปเดตที่ทำการไปรษณีย์เรียบร้อย",
          text: `${payload.office_code} ${payload.name}`,
        });
      } else {
        await api.createPostOffice(payload);
        setNotice("เพิ่มที่ทำการไปรษณีย์ใหม่เรียบร้อย");
        swal.toast({
          icon: "success",
          title: "เพิ่มที่ทำการไปรษณีย์ใหม่เรียบร้อย",
          text: `${payload.office_code} ${payload.name}`,
        });
      }
      resetForm();
      await fetchOffices(search);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ";
      setError(msg);
      void swal.error("บันทึกข้อมูลที่ทำการไม่สำเร็จ", msg);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!confirmDeleteOffice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deletingOffice) {
        setConfirmDeleteOffice(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDeleteOffice, deletingOffice]);

  const handleDelete = async (po: PostOffice) => {
    setDeletingOffice(true);
    setError(null);
    setNotice(null);
    try {
      await api.deletePostOffice(po.id);
      if (editingId === po.id) resetForm();
      setConfirmDeleteOffice(null);
      setNotice(`ลบที่ทำการ ${po.office_code} ${po.name} แล้ว`);
      swal.toast({
        icon: "success",
        title: "ลบที่ทำการไปรษณีย์เรียบร้อย",
        text: `${po.office_code} ${po.name}`,
      });
      await fetchOffices(search);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "ลบข้อมูลไม่สำเร็จ";
      setError(msg);
      setConfirmDeleteOffice(null);
      void swal.error("ลบที่ทำการไม่สำเร็จ", msg);
    } finally {
      setDeletingOffice(false);
    }
  };

  return (
    <div className="bo-po-split">
      {/* Left 50%: Form + Table */}
      <div
        style={{
          background: "#F7F6F2",
          borderRight: "1px solid #D6D3CE",
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "14px 20px",
            background: "#FFFFFF",
            borderBottom: "1px solid #D6D3CE",
            borderTop: "3px solid #C8102E",
            flexShrink: 0,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div>
            <div
              className="mono-num"
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: "#C8102E",
                letterSpacing: "0.06em",
              }}
            >
              POST OFFICE DIRECTORY
            </div>
            <h1 style={{ margin: "2px 0 2px", fontSize: 18, fontWeight: 700, color: "#18181B" }}>
              จัดการที่ทำการไปรษณีย์
            </h1>
            <div style={{ fontSize: 12, color: "#52525B" }}>
              กรอกพิกัดหรือคลิกบนแผนที่ 2D ด้านขวาเพื่อเติมค่า Latitude / Longitude อัตโนมัติ
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              className="bo-btn bo-btn-sm"
              onClick={() => setFormOpen((v) => !v)}
              title={formOpen ? "ย่อฟอร์มเพื่อดูตารางเต็มพื้นที่" : "เปิดฟอร์มเพิ่ม/แก้ไขที่ทำการ"}
            >
              {formOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>{formOpen ? "ซ่อนฟอร์ม" : editingId ? "เปิดฟอร์มแก้ไข" : "เปิดฟอร์มเพิ่ม"}</span>
            </button>
          )}
        </div>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
            padding: 16,
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {error && (
            <div
              style={{
                padding: "9px 12px",
                background: "#FEF2F2",
                border: "1px solid #FCA5A5",
                color: "#991B1B",
                fontSize: 13,
                borderRadius: 3,
                flexShrink: 0,
              }}
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              style={{
                padding: "9px 12px",
                background: "#ECFDF5",
                border: "1px solid #A7F3D0",
                color: "#065F46",
                fontSize: 12.5,
                borderRadius: 3,
                flexShrink: 0,
              }}
            >
              {notice}
            </div>
          )}

          {/* Create / Edit Form */}
          {canEdit && formOpen && (
            <form
              onSubmit={handleSubmit}
              style={{
                background: "#FFFFFF",
                border: editingId ? "1px solid #C8102E" : "1px solid #D6D3CE",
                borderLeft: editingId ? "3px solid #C8102E" : "1px solid #D6D3CE",
                borderRadius: 2,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                  {editingId
                    ? `แก้ไขข้อมูลที่ทำการ (${officeCode})`
                    : "เพิ่มที่ทำการไปรษณีย์ใหม่"}
                </span>
                {editingId && (
                  <button
                    type="button"
                    className="bo-btn bo-btn-sm"
                    onClick={resetForm}
                  >
                    ยกเลิกแก้ไข
                  </button>
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "140px 1fr",
                  gap: 8,
                }}
              >
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: 11.5,
                      color: "#52525B",
                      marginBottom: 3,
                    }}
                  >
                    รหัสที่ทำการ *
                  </label>
                  <input
                    className="bo-input mono-num"
                    placeholder="เช่น 10110"
                    value={officeCode}
                    onChange={(e) => setOfficeCode(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: 11.5,
                      color: "#52525B",
                      marginBottom: 3,
                    }}
                  >
                    ชื่อที่ทำการไปรษณีย์ *
                  </label>
                  <input
                    className="bo-input"
                    placeholder="เช่น ศป.หลักสี่ (กรุงเทพฯ)"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: 11.5,
                    color: "#52525B",
                    marginBottom: 3,
                  }}
                >
                  วางพิกัดจาก Google Maps (แยก Lat / Lng อัตโนมัติ)
                </label>
                <input
                  className="bo-input mono-num"
                  placeholder="วางเช่น 13.8876, 100.5784 หรือ URL จาก Google Maps"
                  value={gmapsPaste}
                  onChange={(e) => handleGmapsPaste(e.target.value)}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr auto",
                  gap: 8,
                  alignItems: "end",
                }}
              >
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: 11.5,
                      color: "#52525B",
                      marginBottom: 3,
                    }}
                  >
                    Latitude *
                  </label>
                  <input
                    type="number"
                    step="any"
                    className="bo-input mono-num"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: 11.5,
                      color: "#52525B",
                      marginBottom: 3,
                    }}
                  >
                    Longitude *
                  </label>
                  <input
                    type="number"
                    step="any"
                    className="bo-input mono-num"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="bo-btn bo-btn-primary"
                  disabled={saving}
                >
                  <Plus size={15} />
                  <span>{editingId ? "บันทึกแก้ไข" : "เพิ่มที่ทำการ"}</span>
                </button>
              </div>
            </form>
          )}

          {/* Table + Search + Scroll + Pagination */}
          <div
            style={{
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderRadius: 3,
              display: "flex",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: 10,
                borderBottom: "1px solid #D6D3CE",
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "#FAF9F6",
                flexShrink: 0,
              }}
            >
              <div style={{ position: "relative", flex: 1 }}>
                <Search
                  size={14}
                  color="#71717A"
                  style={{ position: "absolute", left: 10, top: 11 }}
                />
                <input
                  className="bo-input"
                  style={{ paddingLeft: 30, paddingRight: search ? 28 : 10 }}
                  placeholder="ค้นหาด้วย office_code หรือชื่อที่ทำการ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    style={{
                      position: "absolute",
                      right: 6,
                      top: 7,
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      color: "#71717A",
                      padding: 3,
                      display: "inline-flex",
                    }}
                    title="ล้างคำค้นหา"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <span
                className="mono-num"
                style={{
                  fontSize: 12,
                  color: "#52525B",
                  whiteSpace: "nowrap",
                  paddingRight: 4,
                }}
              >
                {offices.length} แห่ง
              </span>
            </div>

            <div
              className="bo-scroll"
              style={{ flex: 1, minHeight: 0, overflowX: "auto", overflowY: "auto" }}
            >
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: 12.5,
                }}
              >
                <thead style={{ position: "sticky", top: 0, zIndex: 2 }}>
                  <tr
                    style={{
                      background: "#F7F6F2",
                      borderBottom: "1px solid #D6D3CE",
                      textAlign: "left",
                      color: "#52525B",
                    }}
                  >
                    <th style={{ padding: "8px 10px" }}>รหัส</th>
                    <th style={{ padding: "8px 10px" }}>ชื่อที่ทำการ</th>
                    <th style={{ padding: "8px 10px" }}>พิกัด (Lat, Lng)</th>
                    <th style={{ padding: "8px 10px", textAlign: "right" }}>
                      จัดการ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <tr key={`po-skel-${idx}`} style={{ borderBottom: "1px solid #E7E5E0" }}>
                        <td style={{ padding: "10px" }}>
                          <div className="bo-skeleton" style={{ height: 14, width: 48 }} />
                        </td>
                        <td style={{ padding: "10px" }}>
                          <div className="bo-skeleton" style={{ height: 14, width: "75%" }} />
                        </td>
                        <td style={{ padding: "10px" }}>
                          <div className="bo-skeleton" style={{ height: 14, width: 112 }} />
                        </td>
                        <td style={{ padding: "10px" }}>
                          <div className="bo-skeleton" style={{ height: 22, width: 76, marginLeft: "auto" }} />
                        </td>
                      </tr>
                    ))
                  ) : pagedOffices.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          padding: 24,
                          textAlign: "center",
                          color: "#71717A",
                        }}
                      >
                        ไม่พบข้อมูลที่ทำการไปรษณีย์
                      </td>
                    </tr>
                  ) : (
                    pagedOffices.map((po) => {
                    const inUse = (po.stop_ref_count ?? 0) > 0;
                    return (
                      <tr
                        key={po.id}
                        style={{
                          borderBottom: "1px solid #E4E4E7",
                          background:
                            editingId === po.id ? "#FEF2F2" : "#FFFFFF",
                        }}
                      >
                        <td
                          className="mono-num"
                          style={{
                            padding: "8px 10px",
                            fontWeight: 700,
                            borderLeft:
                              editingId === po.id
                                ? "3px solid #C8102E"
                                : "3px solid transparent",
                          }}
                        >
                          {po.office_code}
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          <div>{po.name}</div>
                          {inUse && (
                            <span
                              className="mono-num"
                              style={{ fontSize: 10.5, color: "#71717A" }}
                            >
                              อ้างอิงในจุดจอด {po.stop_ref_count} รายการ
                            </span>
                          )}
                        </td>
                        <td className="mono-num" style={{ padding: "8px 10px" }}>
                          {po.latitude.toFixed(4)}, {po.longitude.toFixed(4)}
                        </td>
                        <td
                          style={{
                            padding: "8px 10px",
                            textAlign: "right",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 4,
                              alignItems: "center",
                            }}
                          >
                            <button
                              type="button"
                              className="bo-icon-btn"
                              title="ดูตำแหน่งบนแผนที่"
                              onClick={() =>
                                mapRef.current?.flyTo({
                                  center: [po.longitude, po.latitude],
                                  zoom: 11,
                                  duration: 600,
                                })
                              }
                            >
                              <MapPin size={13} />
                            </button>
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  className="bo-icon-btn"
                                  title="แก้ไข"
                                  onClick={() => {
                                    setFormOpen(true);
                                    setEditingId(po.id);
                                    setOfficeCode(po.office_code);
                                    setName(po.name);
                                    setLatitude(String(po.latitude));
                                    setLongitude(String(po.longitude));
                                    mapRef.current?.flyTo({
                                      center: [po.longitude, po.latitude],
                                      zoom: 11,
                                      duration: 600,
                                    });
                                  }}
                                >
                                  <Edit3 size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="bo-icon-btn is-danger"
                                  disabled={inUse}
                                  title={
                                    inUse
                                      ? `ลบไม่ได้เนื่องจากถูกอ้างอิงในจุดจอด ${po.stop_ref_count} รายการ`
                                      : "ลบที่ทำการ"
                                  }
                                  onClick={() => setConfirmDeleteOffice(po)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {offices.length > 0 && (
              <div
                style={{
                  padding: "10px 12px",
                  borderTop: "1px solid #D6D3CE",
                  background: "#FAF9F6",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  flexShrink: 0,
                }}
              >
                <span className="mono-num" style={{ fontSize: 12, color: "#52525B" }}>
                  แสดง {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, offices.length)} จากทั้งหมด{" "}
                  {offices.length} แห่ง
                </span>

                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    className="bo-btn bo-btn-sm"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    title="หน้าก่อนหน้า"
                  >
                    <ChevronLeft size={14} />
                    <span>ก่อนหน้า</span>
                  </button>

                  {pageNumbers.map((item, idx) =>
                    item === "..." ? (
                      <span
                        key={`dots-${idx}`}
                        className="mono-num"
                        style={{ padding: "0 4px", fontSize: 12, color: "#71717A" }}
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className={`bo-btn bo-btn-sm mono-num ${
                          item === safePage ? "bo-btn-primary" : ""
                        }`}
                        style={{ minWidth: 30, padding: "0 8px" }}
                        onClick={() => setPage(item)}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    className="bo-btn bo-btn-sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    title="หน้าถัดไป"
                  >
                    <span>ถัดไป</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right 50%: Clean 2D Map Picker */}
      <div style={{ position: "relative", minHeight: 420, height: "100%", width: "100%" }}>
        <div ref={mapContainerRef} style={{ width: "100%", height: "100%" }} />
        <div
          style={{
            position: "absolute",
            top: 14,
            left: 14,
            right: 68,
            maxWidth: 440,
            background: "#FFFFFF",
            border: "1px solid #D6D3CE",
            padding: "8px 12px",
            fontSize: 12,
            color: "#18181B",
            borderRadius: 3,
          }}
        >
          <strong>แผนที่ปักหมุด 2D:</strong> คลิกจุดใดก็ได้บนแผนที่เพื่อเติมค่า{" "}
          <span className="mono-num">Lat / Lng</span> ลงในฟอร์มทันที
        </div>
        <div
          style={{
            position: "absolute",
            top: 14,
            right: 14,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            style={{ width: 32, height: 32, padding: 0 }}
            title="ซูมเข้า"
            onClick={() => mapRef.current?.zoomIn({ duration: 300 })}
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            style={{ width: 32, height: 32, padding: 0 }}
            title="ซูมออก"
            onClick={() => mapRef.current?.zoomOut({ duration: 300 })}
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className="bo-btn bo-btn-sm"
            style={{ width: 32, height: 32, padding: 0 }}
            title="รีเซ็ตมุมมองทั้งภูมิภาค"
            onClick={() =>
              mapRef.current?.flyTo({
                center: [99.95, 16.35],
                zoom: 7.2,
                duration: 500,
              })
            }
          >
            <RotateCcw size={13} />
          </button>
        </div>

        {/* Bottom-left live draft pin coordinate readout */}
        <div
          style={{
            position: "absolute",
            bottom: 14,
            left: 14,
            background: "#18181B",
            color: "#F4F4F5",
            border: "1px solid #27272A",
            borderLeft: "3px solid #F5B700",
            borderRadius: 2,
            padding: "6px 10px",
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 11.5,
          }}
        >
          <span className="mono-num" style={{ color: "#A1A1AA", fontSize: 10.5 }}>
            DRAFT PIN
          </span>
          <span className="mono-num" style={{ fontWeight: 700, color: "#FFFFFF" }}>
            {Number.isFinite(Number(latitude)) ? Number(latitude).toFixed(6) : "—"},{" "}
            {Number.isFinite(Number(longitude)) ? Number(longitude).toFixed(6) : "—"}
          </span>
          <button
            type="button"
            onClick={() => {
              const lat = Number(latitude);
              const lng = Number(longitude);
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                mapRef.current?.flyTo({ center: [lng, lat], zoom: 11, duration: 500 });
              }
            }}
            style={{
              background: "#27272A",
              color: "#F4F4F5",
              border: "1px solid #3F3F46",
              borderRadius: 2,
              padding: "2px 6px",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: 11,
              cursor: "pointer",
              fontFamily: "var(--font-thai)",
            }}
            title="เลื่อนแผนที่ไปยังหมุดปัจจุบัน"
          >
            <Crosshair size={11} />
            <span>ไปที่หมุด</span>
          </button>
        </div>
      </div>

      {/* Confirm Delete Post Office Modal */}
      {confirmDeleteOffice && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 65,
            background: "rgba(24, 24, 27, 0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
          onClick={() => !deletingOffice && setConfirmDeleteOffice(null)}
        >
          <div
            style={{
              width: "min(420px, 100%)",
              background: "#FFFFFF",
              border: "1px solid #D6D3CE",
              borderTop: "3px solid #C8102E",
              borderRadius: 2,
              padding: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700 }}>
              ยืนยันการลบที่ทำการไปรษณีย์
            </h3>
            <p
              style={{
                margin: "0 0 16px",
                fontSize: 13.5,
                color: "#52525B",
                lineHeight: 1.5,
              }}
            >
              ต้องการลบที่ทำการ{" "}
              <strong className="mono-num" style={{ color: "#18181B" }}>
                {confirmDeleteOffice.office_code}
              </strong>{" "}
              ({confirmDeleteOffice.name}) ออกจากระบบใช่หรือไม่?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="bo-btn"
                disabled={deletingOffice}
                onClick={() => setConfirmDeleteOffice(null)}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="bo-btn bo-btn-primary"
                disabled={deletingOffice}
                onClick={() => handleDelete(confirmDeleteOffice)}
              >
                <Trash2 size={14} />
                <span>{deletingOffice ? "กำลังลบ..." : "ยืนยันลบที่ทำการ"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


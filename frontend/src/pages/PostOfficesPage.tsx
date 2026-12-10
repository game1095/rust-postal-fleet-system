import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from "maplibre-gl";
import { ChevronLeft, ChevronRight, Edit3, MapPin, Plus, Search, Trash2 } from "lucide-react";
import { api } from "../api";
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [officeCode, setOfficeCode] = useState("");
  const [name, setName] = useState("");
  const [latitude, setLatitude] = useState("16.8211");
  const [longitude, setLongitude] = useState("100.2659");
  const [gmapsPaste, setGmapsPaste] = useState("");
  const [saving, setSaving] = useState(false);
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
        const lat = Number(e.lngLat.lat.toFixed(6));
        const lng = Number(e.lngLat.lng.toFixed(6));
        setLatitude(String(lat));
        setLongitude(String(lng));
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
      } else {
        await api.createPostOffice(payload);
        setNotice("เพิ่มที่ทำการไปรษณีย์ใหม่เรียบร้อย");
      }
      resetForm();
      await fetchOffices(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (po: PostOffice) => {
    setError(null);
    setNotice(null);
    try {
      await api.deletePostOffice(po.id);
      if (editingId === po.id) resetForm();
      setNotice(`ลบที่ทำการ ${po.office_code} ${po.name} แล้ว`);
      await fetchOffices(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ลบข้อมูลไม่สำเร็จ");
    }
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        height: "100vh",
        overflow: "hidden",
      }}
    >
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
            padding: "16px 20px",
            background: "#FFFFFF",
            borderBottom: "1px solid #D6D3CE",
            flexShrink: 0,
          }}
        >
          <h1 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>
            จัดการที่ทำการไปรษณีย์ (Post Offices)
          </h1>
          <div style={{ fontSize: 12.5, color: "#52525B" }}>
            กรอกพิกัดหรือคลิกบนแผนที่ 2D ด้านขวาเพื่อเติมค่า Latitude / Longitude อัตโนมัติ
          </div>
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
          {canEdit && (
            <form
              onSubmit={handleSubmit}
              style={{
                background: "#FFFFFF",
                border: "1px solid #D6D3CE",
                borderRadius: 3,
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
              <Search size={14} color="#71717A" />
              <input
                className="bo-input"
                placeholder="ค้นหาด้วย office_code หรือชื่อที่ทำการ..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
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

            <div style={{ flex: 1, minHeight: 0, overflowX: "auto", overflowY: "auto" }}>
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
                    <tr>
                      <td colSpan={4} style={{ padding: 20, textAlign: "center" }}>
                        กำลังโหลด...
                      </td>
                    </tr>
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
                          style={{ padding: "8px 10px", fontWeight: 700 }}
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
                              className="bo-btn bo-btn-sm"
                              style={{ padding: "0 7px" }}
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
                                  className="bo-btn bo-btn-sm"
                                  style={{ padding: "0 7px" }}
                                  title="แก้ไข"
                                  onClick={() => {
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
                                  className="bo-btn bo-btn-sm"
                                  style={{ padding: "0 7px" }}
                                  title={
                                    inUse
                                      ? "ลบไม่ได้เนื่องจากถูกอ้างอิงในสัญญา"
                                      : "ลบที่ทำการ"
                                  }
                                  onClick={() => handleDelete(po)}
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
      <div style={{ position: "relative", height: "100%", width: "100%" }}>
        <div ref={mapContainerRef} style={{ width: "100%", height: "100%" }} />
        <div
          style={{
            position: "absolute",
            top: 14,
            left: 14,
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
      </div>
    </div>
  );
}


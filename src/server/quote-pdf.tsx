import "server-only";
// Báo giá PDF theo nhận diện BRANDO (navy #1F3153, cam #FD5115 → #FE9C39, font Be Vietnam Pro).
// Dựng trực tiếp bằng @react-pdf/renderer nên không phụ thuộc mẫu Google Docs và chạy được cả ở chế độ mock.
import path from "node:path";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatVnd } from "@/lib/pricing";
import type { Quote } from "@/lib/types";

const NAVY = "#1F3153";
const NAVY_DEEP = "#0F1153";
const ORANGE = "#FD5115";
const AMBER = "#FE9C39";
const ORANGE_SOFT = "#FFF1EA";
const INK = "#1F2937";
const MUTED = "#6B7280";
const LINE = "#E5E7EB";

let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  const dir = path.join(process.cwd(), "assets", "fonts");
  Font.register({
    family: "BeVietnamPro",
    fonts: [
      { src: path.join(dir, "BeVietnamPro_400Regular.ttf"), fontWeight: 400 },
      { src: path.join(dir, "BeVietnamPro_500Medium.ttf"), fontWeight: 500 },
      { src: path.join(dir, "BeVietnamPro_600SemiBold.ttf"), fontWeight: 600 },
      { src: path.join(dir, "BeVietnamPro_700Bold.ttf"), fontWeight: 700 },
    ],
  });
  // Không ngắt từ tiếng Việt bằng gạch nối.
  Font.registerHyphenationCallback((word) => [word]);
  fontsReady = true;
}

const s = StyleSheet.create({
  page: { fontFamily: "BeVietnamPro", fontSize: 9.5, color: INK, paddingTop: 28, paddingBottom: 56 },
  // Hero kéo lên sát mép trên trang 1; các trang sau giữ lề trên 28pt.
  hero: { marginTop: -28, backgroundColor: NAVY, paddingHorizontal: 40, paddingTop: 28, paddingBottom: 22, flexDirection: "row", justifyContent: "space-between" },
  logo: { fontSize: 26, fontWeight: 700, color: ORANGE, letterSpacing: -0.5 },
  logoSub: { fontSize: 8, color: "#C7CEDD", letterSpacing: 2, marginTop: 2 },
  heroTitle: { fontSize: 15, fontWeight: 700, color: "#FFFFFF", textAlign: "right" },
  heroMeta: { fontSize: 8.5, color: "#C7CEDD", textAlign: "right", marginTop: 3 },
  heroNo: { fontSize: 9, fontWeight: 600, color: AMBER, textAlign: "right", marginTop: 6 },
  accent: { flexDirection: "row", height: 4 },
  body: { paddingHorizontal: 40, paddingTop: 22 },
  eyebrow: { fontSize: 7.5, fontWeight: 600, color: ORANGE, letterSpacing: 1.5, marginBottom: 4 },
  parties: { flexDirection: "row", gap: 12, marginBottom: 18 },
  card: { flex: 1, borderWidth: 1, borderColor: LINE, borderRadius: 6, padding: 12 },
  cardName: { fontSize: 12, fontWeight: 700, color: NAVY, marginBottom: 3 },
  cardLine: { fontSize: 8.5, color: MUTED, marginTop: 1.5 },
  table: { borderRadius: 6, overflow: "hidden", borderWidth: 1, borderColor: LINE },
  th: { flexDirection: "row", backgroundColor: NAVY, paddingVertical: 7, paddingHorizontal: 8 },
  thText: { color: "#FFFFFF", fontSize: 8, fontWeight: 600, letterSpacing: 0.4 },
  tr: { flexDirection: "row", paddingVertical: 7, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: LINE },
  trAlt: { backgroundColor: "#FAFAFB" },
  cNo: { width: 20 },
  cItem: { flex: 1, paddingRight: 8 },
  cQty: { width: 62, textAlign: "right" },
  cPrice: { width: 82, textAlign: "right" },
  cAmount: { width: 88, textAlign: "right" },
  itemName: { fontWeight: 600, color: NAVY },
  itemDesc: { fontSize: 8, color: MUTED, marginTop: 2 },
  flex: { color: ORANGE, fontWeight: 500 },
  totalsWrap: { flexDirection: "row", justifyContent: "flex-end", marginTop: 12 },
  totals: { width: 250 },
  tRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, paddingHorizontal: 10 },
  tLabel: { color: MUTED },
  tGrand: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 6, backgroundColor: ORANGE },
  tGrandText: { color: "#FFFFFF", fontWeight: 700, fontSize: 11 },
  section: { marginTop: 18 },
  sectionTitle: { fontSize: 11, fontWeight: 700, color: NAVY, marginBottom: 6 },
  benefit: { flexDirection: "row", marginBottom: 4 },
  bullet: { width: 12, color: ORANGE, fontWeight: 700 },
  src: { fontSize: 7.5, color: MUTED },
  terms: { flexDirection: "row", gap: 12, marginTop: 18 },
  termCard: { flex: 1, backgroundColor: ORANGE_SOFT, borderRadius: 6, padding: 12, borderLeftWidth: 3, borderLeftColor: ORANGE },
  sign: { flexDirection: "row", justifyContent: "space-between", marginTop: 28 },
  signBox: { width: 200, alignItems: "center" },
  signLabel: { fontSize: 8.5, fontWeight: 600, color: NAVY },
  signHint: { fontSize: 7.5, color: MUTED, marginTop: 2, marginBottom: 56 },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, height: 34, backgroundColor: NAVY_DEEP, paddingHorizontal: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  footerText: { fontSize: 7.5, color: "#C7CEDD" },
});

function Accent() {
  return (
    <View style={s.accent}>
      <View style={{ flex: 3, backgroundColor: ORANGE }} />
      <View style={{ flex: 2, backgroundColor: AMBER }} />
    </View>
  );
}

export function QuoteDocument({ q }: { q: Quote }) {
  const t = q.totals;
  const c = q.clientSnapshot;
  return (
    <Document title={`Báo giá ${c.name} v${q.version}`} author="BRANDO" creator="BRANDO Sales Assistant">
      <Page size="A4" style={s.page}>
        <View style={s.hero}>
          <View>
            <Text style={s.logo}>brando</Text>
            <Text style={s.logoSub}>BRANDO.VN</Text>
          </View>
          <View>
            <Text style={s.heroTitle}>BÁO GIÁ DỊCH VỤ MARKETING</Text>
            <Text style={s.heroNo}>Số báo giá: v{q.version} · {q.packageName}</Text>
            <Text style={s.heroMeta}>
              Ngày {q.issueDate} · Hiệu lực {q.validityDays} ngày (đến {q.validUntil})
            </Text>
          </View>
        </View>
        <Accent />

        <View style={s.body}>
          <View style={s.parties}>
            <View style={s.card}>
              <Text style={s.eyebrow}>KÍNH GỬI</Text>
              <Text style={s.cardName}>{c.name}</Text>
              {c.industry ? <Text style={s.cardLine}>Ngành: {c.industry}</Text> : null}
              {c.address ? <Text style={s.cardLine}>Địa chỉ: {c.address}</Text> : null}
              {c.phone ? <Text style={s.cardLine}>Điện thoại: {c.phone}</Text> : null}
            </View>
            <View style={s.card}>
              <Text style={s.eyebrow}>NGƯỜI PHỤ TRÁCH</Text>
              <Text style={s.cardName}>{q.ownerName}</Text>
              <Text style={s.cardLine}>{q.ownerEmail}</Text>
              <Text style={s.cardLine}>BRANDO · brando.vn</Text>
            </View>
          </View>

          <Text style={s.eyebrow}>HẠNG MỤC DỊCH VỤ</Text>
          <View style={s.table}>
            <View style={s.th}>
              <Text style={[s.thText, s.cNo]}>#</Text>
              <Text style={[s.thText, s.cItem]}>HẠNG MỤC</Text>
              <Text style={[s.thText, s.cQty]}>SỐ LƯỢNG</Text>
              <Text style={[s.thText, s.cPrice]}>ĐƠN GIÁ</Text>
              <Text style={[s.thText, s.cAmount]}>THÀNH TIỀN</Text>
            </View>
            {q.lines.map((l, i) => (
              <View key={l.code + i} style={i % 2 ? [s.tr, s.trAlt] : s.tr} wrap={false}>
                <Text style={[s.cNo, { color: MUTED }]}>{i + 1}</Text>
                <View style={s.cItem}>
                  <Text style={s.itemName}>{l.name}</Text>
                  {l.description ? <Text style={s.itemDesc}>{l.description}</Text> : null}
                </View>
                <Text style={s.cQty}>
                  {l.quantity} {l.unit}
                </Text>
                {l.unitPrice === 0 ? (
                  <>
                    <Text style={[s.cPrice, s.flex]}>Báo giá riêng</Text>
                    <Text style={[s.cAmount, s.flex]}>Báo giá riêng</Text>
                  </>
                ) : (
                  <>
                    <Text style={s.cPrice}>{formatVnd(l.unitPrice)}</Text>
                    <Text style={[s.cAmount, { fontWeight: 600 }]}>{formatVnd(l.amount)}</Text>
                  </>
                )}
              </View>
            ))}
          </View>

          <View style={s.totalsWrap} wrap={false}>
            <View style={s.totals}>
              <View style={s.tRow}>
                <Text style={s.tLabel}>Cộng</Text>
                <Text>{formatVnd(t.subtotal)}</Text>
              </View>
              {t.discountPercent > 0 && (
                <View style={s.tRow}>
                  <Text style={s.tLabel}>Chiết khấu {t.discountPercent}%</Text>
                  <Text style={{ color: ORANGE }}>−{formatVnd(t.discountAmount)}</Text>
                </View>
              )}
              <View style={s.tRow}>
                <Text style={s.tLabel}>VAT {t.vatPercent}%</Text>
                <Text>{formatVnd(t.vatAmount)}</Text>
              </View>
              <View style={s.tGrand}>
                <Text style={s.tGrandText}>TỔNG CỘNG</Text>
                <Text style={s.tGrandText}>{formatVnd(t.total)}</Text>
              </View>
            </View>
          </View>

          {q.showBenefits && q.benefits.length > 0 && (
            <View style={s.section} wrap={false}>
              <Text style={s.sectionTitle}>Lợi ích cho doanh nghiệp</Text>
              {q.benefits.map((b, i) => (
                <View key={i} style={s.benefit}>
                  <Text style={s.bullet}>•</Text>
                  <Text style={{ flex: 1 }}>
                    {b.text}
                    {b.stat ? <Text style={s.src}> (Nguồn: {b.stat.source_name}, {b.stat.year})</Text> : null}
                  </Text>
                </View>
              ))}
            </View>
          )}

          <View style={s.terms} wrap={false}>
            <View style={s.termCard}>
              <Text style={s.eyebrow}>ĐIỀU KHOẢN THANH TOÁN</Text>
              <Text>{q.paymentTerms}</Text>
            </View>
            <View style={s.termCard}>
              <Text style={s.eyebrow}>TIẾN ĐỘ TRIỂN KHAI</Text>
              <Text>{q.timeline}</Text>
            </View>
          </View>

          <View style={s.sign} wrap={false}>
            <View style={s.signBox}>
              <Text style={s.signLabel}>ĐẠI DIỆN KHÁCH HÀNG</Text>
              <Text style={s.signHint}>(Ký, ghi rõ họ tên)</Text>
            </View>
            <View style={s.signBox}>
              <Text style={s.signLabel}>ĐẠI DIỆN BRANDO</Text>
              <Text style={s.signHint}>{q.ownerName}</Text>
            </View>
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text style={s.footerText}>BRANDO · Báo giá v{q.version} cho {c.name}</Text>
          <Text style={s.footerText} render={({ pageNumber, totalPages }) => `Trang ${pageNumber}/${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderQuotePdf(q: Quote): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(<QuoteDocument q={q} />);
}

import dayjs from "dayjs";
import { getStatusName, STATUS_PRIORITY } from "../constants/claimStatus";
import { getAwaitingConfirm } from "./claimConfirm";

export const statusNameOf = (claim) =>
  getStatusName(String(claim?.current_status ?? claim?.status_id ?? claim?.status ?? "").trim() || "5");

export const isDeliveredClaim = (claim) => statusNameOf(claim) === "Delivered";

export const getClaimGroup = (claim) => {
  const name = statusNameOf(claim);
  if (name === "Delivered") return "delivered";
  if (name === "Pending") return "new";
  return "processing";
};

const claimTime = (claim) => {
  const d = dayjs(claim?.created_at || claim?.claim_date || claim?.createdDate);
  return d.isValid() ? d.valueOf() : 0;
};

export const isOverdueClaim = (claim, days, now = dayjs()) => {
  if (isDeliveredClaim(claim)) return false;
  const t = claimTime(claim);
  if (!t) return false;
  return dayjs(now).diff(dayjs(t), "day") >= days;
};

export const getDashboardSummary = (claims = [], now = dayjs()) => {
  const list = Array.isArray(claims) ? claims : [];
  const summary = { total: list.length, new: 0, processing: 0, delivered: 0, overdue3: 0, overdue7: 0 };
  list.forEach((c) => {
    summary[getClaimGroup(c)] += 1;
    if (isOverdueClaim(c, 3, now)) summary.overdue3 += 1;
    if (isOverdueClaim(c, 7, now)) summary.overdue7 += 1;
  });
  return summary;
};

export const sortByPriorityThenNewest = (claims = []) =>
  [...(Array.isArray(claims) ? claims : [])].sort((a, b) => {
    const pa = STATUS_PRIORITY[statusNameOf(a)] ?? 99;
    const pb = STATUS_PRIORITY[statusNameOf(b)] ?? 99;
    if (pa !== pb) return pa - pb;
    return claimTime(b) - claimTime(a);
  });

export const getLatestClaims = (claims = [], limit = 8) => sortByPriorityThenNewest(claims).slice(0, limit);

// ลำดับความสำคัญฝั่งลูกค้า/agent — อันที่ต้องสนใจมากสุดอยู่บน
//   0 รอยืนยันการส่ง (ต้องกดเอง มีเวลาจำกัด)
//   1 รอยืนยันรับสินค้า (ต้องกดเอง)
//   2 Shipping   สินค้ากำลังมาส่ง เตรียมรับ
//   3 Rejected   ไม่อนุมัติ ควรรับทราบ
//   4 Processing → 5 Approved → 6 Pending  (รอฝั่งบริษัทดำเนินการ)
//   7 Delivered  เสร็จแล้ว
const CUSTOMER_ATTENTION_RANK = {
  awaitSubmit: 0,
  awaitReceive: 1,
  Shipping: 2,
  Rejected: 3,
  Processing: 4,
  Approved: 5,
  Pending: 6,
  Delivered: 7,
};

export const customerAttentionRank = (claim, logs = []) => {
  const statusName = statusNameOf(claim);
  const awaiting = getAwaitingConfirm(statusName, logs);
  if (awaiting === "submit") return CUSTOMER_ATTENTION_RANK.awaitSubmit;
  if (awaiting === "receive") return CUSTOMER_ATTENTION_RANK.awaitReceive;
  return CUSTOMER_ATTENTION_RANK[statusName] ?? 99;
};

// เรียงตามความสำคัญก่อน แล้วค่อยตามวันที่ (order: "newest" | "oldest")
export const sortClaimsByAttention = (claims = [], logsMap = {}, order = "newest") =>
  [...(Array.isArray(claims) ? claims : [])]
    .map((claim) => ({ claim, rank: customerAttentionRank(claim, logsMap[String(claim?.claim_id)] || []) }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      const diff = claimTime(a.claim) - claimTime(b.claim);
      return order === "oldest" ? diff : -diff;
    })
    .map((x) => x.claim);

export const matchesClaimSearch = (claim, searchTerm, itemsMap = {}) => {
  const q = String(searchTerm || "").trim().toLowerCase();
  if (!q) return true;

  const haystack = [claim?.claim_no, claim?.claim_id, claim?.item_name];
  const items = Array.isArray(claim?.items) && claim.items.length > 0 ? claim.items : [claim];
  items.forEach((i) => {
    const id = i?.item_id ?? i?.item_code;
    haystack.push(itemsMap[String(id)], i?.item_name, i?.name, id, i?.lot_no);
  });

  return haystack.some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
};

export const getDisplayQty = (item) => {
  if (!item) return 0;
  const picked = [item.qtyreceived, item.qtychang, item.qty].find((v) => Number(v) > 0);
  return picked !== undefined ? Number(picked) : Number(item.qty ?? 0) || 0;
};

export const getLotLabel = (claim) => {
  const items = Array.isArray(claim?.items) && claim.items.length > 0 ? claim.items : [claim];
  const lots = [...new Set(items.map((i) => String(i?.lot_no ?? "").trim()).filter(Boolean))];
  return lots.join(", ");
};

export const enrichClaimsWithItems = async (claims, fetchItems, cache) => {
  const store = cache instanceof Map ? cache : new Map();
  return Promise.all(
    (Array.isArray(claims) ? claims : []).map(async (claim) => {
      const key = `${claim.claim_id}|${claim.current_status ?? ""}|${claim.updated_at ?? ""}`;
      let rawItems = store.get(key);
      if (!rawItems) {
        try {
          const res = await fetchItems(claim.claim_id);
          rawItems = Array.isArray(res) ? res : res?.data || [];
          store.set(key, rawItems);
        } catch (err) {
          console.error(`Error fetching items for claim ${claim.claim_id}`, err);
          rawItems = [];
        }
      }
      if (rawItems.length === 0) return claim;
      const first = rawItems[0];
      return {
        ...claim,
        item_id: first.item_id,
        qty: first.qty,
        remark: first.remark,
        lot_no: first.lot_no,
        items: rawItems,
      };
    })
  );
};

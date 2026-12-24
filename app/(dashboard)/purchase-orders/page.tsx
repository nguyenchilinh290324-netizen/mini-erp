'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

type DateRangePreset =
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'all'
  | 'custom';

type DateField = 'order_date' | 'expected_date';

interface SummaryData {
  total_orders: number;
  total_in_period: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  overdue_count: number;
  status_counts: Record<string, number>;
}

const EMPTY_SUMMARY: SummaryData = {
  total_orders: 0,
  total_in_period: 0,
  total_amount: 0,
  paid_amount: 0,
  remaining_amount: 0,
  overdue_count: 0,
  status_counts: {},
};

const RANGE_PRESETS: { key: Exclude<DateRangePreset, 'custom'>; label: string }[] = [
  { key: 'this_week', label: 'Tuần này' },
  { key: 'last_week', label: 'Tuần trước' },
  { key: 'this_month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: 'this_quarter', label: 'Quý này' },
  { key: 'all', label: 'Tất cả' },
];

const STATUS_TABS = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'PENDING', label: 'Chờ duyệt' },
  { key: 'APPROVED', label: 'Đã duyệt / Chờ nhập' },
  { key: 'COMPLETED', label: 'Đã nhập kho' },
  { key: 'CANCELLED', label: 'Đã huỷ' },
];

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetRange(preset: Exclude<DateRangePreset, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  if (preset === 'this_week' || preset === 'last_week') {
    const day = now.getDay(); // 0: CN, 1: T2 ... 6: T7
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(y, m, now.getDate() + diffToMonday - (preset === 'last_week' ? 7 : 0));
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    return { from: toLocalDateStr(monday), to: toLocalDateStr(sunday) };
  }

  if (preset === 'this_month') {
    return {
      from: toLocalDateStr(new Date(y, m, 1)),
      to: toLocalDateStr(new Date(y, m + 1, 0)),
    };
  }

  if (preset === 'last_month') {
    return {
      from: toLocalDateStr(new Date(y, m - 1, 1)),
      to: toLocalDateStr(new Date(y, m, 0)),
    };
  }

  if (preset === 'this_quarter') {
    const qStart = Math.floor(m / 3) * 3;
    return {
      from: toLocalDateStr(new Date(y, qStart, 1)),
      to: toLocalDateStr(new Date(y, qStart + 3, 0)),
    };
  }

  return { from: '', to: '' };
}

function formatDateVN(value?: string | null): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('vi-VN');
}

function PurchaseOrdersContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialPreset = (searchParams.get('range') as DateRangePreset) || 'this_month';
  const defaultDates =
    initialPreset !== 'custom' ? getPresetRange(initialPreset) : { from: '', to: '' };

  const [rangePreset, setRangePreset] = useState<DateRangePreset>(initialPreset);
  const [fromDate, setFromDate] = useState<string>(searchParams.get('from') ?? defaultDates.from);
  const [toDate, setToDate] = useState<string>(searchParams.get('to') ?? defaultDates.to);
  const [dateField, setDateField] = useState<DateField>(
    searchParams.get('dateField') === 'expected_date' ? 'expected_date' : 'order_date'
  );
  const [statusFilter, setStatusFilter] = useState<string>(
    (searchParams.get('status') || 'ALL').toUpperCase()
  );
  const [searchInput, setSearchInput] = useState<string>(searchParams.get('search') || '');
  const [searchQuery, setSearchQuery] = useState<string>(searchParams.get('search') || '');

  const [orders, setOrders] = useState<any[]>([]);
  const [summary, setSummary] = useState<SummaryData>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [isApproving, setIsApproving] = useState(false);

  // Debounce ô tìm kiếm 300ms để hạn chế spam query lên DB
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Đồng bộ URL để F5 hoặc chia sẻ link vẫn giữ nguyên bộ lọc
  useEffect(() => {
    const params = new URLSearchParams();
    if (rangePreset) params.set('range', rangePreset);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    if (dateField !== 'order_date') params.set('dateField', dateField);
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (searchQuery) params.set('search', searchQuery);

    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [rangePreset, fromDate, toDate, dateField, statusFilter, searchQuery, pathname, router]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ includeSummary: '1' });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      params.set('dateField', dateField);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (searchQuery) params.set('search', searchQuery);

      const res = await fetch(`/api/purchase-orders?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data?.error || 'Không thể tải danh sách đơn mua hàng');
        setOrders([]);
        setSummary(EMPTY_SUMMARY);
        return;
      }

      if (Array.isArray(data)) {
        // Trường hợp API bản cũ
        setOrders(data);
        setSummary(EMPTY_SUMMARY);
      } else {
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setSummary(data.summary || EMPTY_SUMMARY);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Lỗi kết nối máy chủ khi tải danh sách đơn hàng.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, dateField, statusFilter, searchQuery]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleSelectPreset = (preset: Exclude<DateRangePreset, 'custom'>) => {
    const next = getPresetRange(preset);
    setRangePreset(preset);
    setFromDate(next.from);
    setToDate(next.to);
  };

  const handleResetFilters = () => {
    const next = getPresetRange('this_month');
    setRangePreset('this_month');
    setFromDate(next.from);
    setToDate(next.to);
    setDateField('order_date');
    setStatusFilter('ALL');
    setSearchInput('');
    setSearchQuery('');
  };

  const openDetail = async (id: number) => {
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/purchase-orders/${id}`);
      if (res.ok) {
        const data = await res.json();
        setSelectedOrder(data);
      } else {
        alert('Lỗi tải chi tiết đơn hàng');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleApprove = async () => {
    if (
      !selectedOrder ||
      !confirm('Bạn có chắc chắn muốn duyệt đơn PO này và nhập hàng vào kho?')
    ) {
      return;
    }

    setIsApproving(true);
    try {
      const res = await fetch(`/api/purchase-orders/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: selectedOrder.id }),
      });

      if (res.ok) {
        alert('Duyệt đơn và Nhập kho thành công!');
        setSelectedOrder(null);
        loadOrders();
      } else {
        const data = await res.json();
        alert('Lỗi: ' + (data.error || 'Không thể duyệt đơn'));
      }
    } catch {
      alert('Lỗi kết nối máy chủ');
    } finally {
      setIsApproving(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status?.toUpperCase()) {
      case 'PENDING':
        return (
          <span
            style={{
              background: '#fef3c7',
              color: '#d97706',
              padding: '4px 8px',
              borderRadius: '4px',
              fontWeight: 600,
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            ⏳ CHỜ DUYỆT
          </span>
        );
      case 'APPROVED':
        return (
          <span
            style={{
              background: '#dbeafe',
              color: '#2563eb',
              padding: '4px 8px',
              borderRadius: '4px',
              fontWeight: 600,
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            📝 ĐÃ DUYỆT / CHỜ NHẬP
          </span>
        );
      case 'COMPLETED':
        return (
          <span
            style={{
              background: '#dcfce7',
              color: '#16a34a',
              padding: '4px 8px',
              borderRadius: '4px',
              fontWeight: 600,
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            ✅ ĐÃ NHẬP KHO
          </span>
        );
      case 'CANCELLED':
        return (
          <span
            style={{
              background: '#fee2e2',
              color: '#dc2626',
              padding: '4px 8px',
              borderRadius: '4px',
              fontWeight: 600,
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            ❌ ĐÃ HUỶ
          </span>
        );
      default:
        return <span>{status}</span>;
    }
  };

  const getPaymentBadge = (paymentStatus?: string) => {
    switch ((paymentStatus || 'UNPAID').toUpperCase()) {
      case 'PAID':
        return { label: 'Đã TT đủ', bg: '#dcfce7', color: '#15803d' };
      case 'PARTIAL':
        return { label: 'TT một phần', bg: '#fef3c7', color: '#b45309' };
      default:
        return { label: 'Chưa TT', bg: '#f1f5f9', color: '#475569' };
    }
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val || 0);

  return (
    <div
      style={{
        maxWidth: '1360px',
        margin: '0 auto',
        padding: '24px',
        fontFamily: 'Segoe UI, Arial, sans-serif',
      }}
    >
      {/* TIÊU ĐỀ */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#111827', margin: 0 }}>
            🛒 Quản lý Đơn Mua Hàng (PO)
          </h1>
          <p style={{ color: '#64748b', marginTop: '4px', fontSize: '14px' }}>
            Giám sát tiến độ mua hàng theo tuần/tháng, trạng thái duyệt &amp; công nợ NCC
          </p>
        </div>
        <Link
          href="/purchase-orders/create"
          style={{
            backgroundColor: '#10b981',
            color: '#fff',
            padding: '10px 18px',
            borderRadius: '6px',
            textDecoration: 'none',
            fontWeight: 600,
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          + Tạo Đơn PO Mới
        </Link>
      </div>

      {/* 4 THẺ KPI TỔNG HỢP THEO KỲ ĐANG LỌC */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            backgroundColor: '#fff',
            borderRadius: '10px',
            padding: '16px 18px',
            borderLeft: '4px solid #0d56a6',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            SỐ ĐƠN PO ĐANG LỌC
          </div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>
            {summary.total_orders} đơn
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Tổng trong kỳ: {summary.total_in_period} đơn
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#fff',
            borderRadius: '10px',
            padding: '16px 18px',
            borderLeft: '4px solid #16a34a',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            TỔNG GIÁ TRỊ MUA (TRỪ ĐƠN HUỶ)
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: '#15803d', marginTop: '6px' }}>
            {formatCurrency(summary.total_amount)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Đã thanh toán: {formatCurrency(summary.paid_amount)}
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#fff',
            borderRadius: '10px',
            padding: '16px 18px',
            borderLeft: '4px solid #ea580c',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            CÒN PHẢI TRẢ NCC (AP)
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: '#c2410c', marginTop: '6px' }}>
            {formatCurrency(summary.remaining_amount)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Tính theo bộ lọc hiện tại
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#fff',
            borderRadius: '10px',
            padding: '16px 18px',
            borderLeft: '4px solid #dc2626',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            ĐƠN QUÁ HẠN ETA
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 700,
              color: summary.overdue_count > 0 ? '#dc2626' : '#0f172a',
              marginTop: '6px',
            }}
          >
            {summary.overdue_count} đơn
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
            Chưa nhập kho quá ngày dự kiến
          </div>
        </div>
      </div>

      {/* KHUNG BỘ LỌC + BẢNG DỮ LIỆU */}
      <div
        style={{
          backgroundColor: '#fff',
          borderRadius: '10px',
          padding: '20px',
          boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
        }}
      >
        {/* HÀNG 1: CHỌN NHANH TUẦN / THÁNG / QUÝ */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            alignItems: 'center',
            marginBottom: '12px',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#475569', marginRight: '4px' }}>
            Kỳ theo dõi:
          </span>
          {RANGE_PRESETS.map((p) => {
            const active = rangePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => handleSelectPreset(p.key)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid #0d56a6' : '1px solid #cbd5e1',
                  backgroundColor: active ? '#0d56a6' : '#f8fafc',
                  color: active ? '#ffffff' : '#334155',
                }}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleResetFilters}
            style={{
              marginLeft: 'auto',
              padding: '6px 12px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid #cbd5e1',
              backgroundColor: '#fff',
              color: '#475569',
            }}
          >
            ↺ Đặt lại
          </button>
        </div>

        {/* HÀNG 2: TỪ NGÀY - ĐẾN NGÀY + LOẠI NGÀY + TÌM KIẾM */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            alignItems: 'center',
            marginBottom: '14px',
            padding: '12px',
            backgroundColor: '#f8fafc',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
          }}
        >
          <select
            value={dateField}
            onChange={(e) => setDateField(e.target.value as DateField)}
            style={{
              padding: '8px 10px',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              fontSize: '13px',
              backgroundColor: '#fff',
              color: '#1e293b',
            }}
          >
            <option value="order_date">Theo ngày lập đơn</option>
            <option value="expected_date">Theo ngày dự kiến (ETA)</option>
          </select>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
            <span style={{ color: '#475569' }}>Từ</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setRangePreset('custom');
              }}
              style={{
                padding: '7px 10px',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '13px',
                backgroundColor: '#fff',
              }}
            />
            <span style={{ color: '#475569' }}>đến</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setRangePreset('custom');
              }}
              style={{
                padding: '7px 10px',
                border: '1px solid #cbd5e1',
                borderRadius: '6px',
                fontSize: '13px',
                backgroundColor: '#fff',
              }}
            />
          </div>

          <input
            type="text"
            placeholder="Tìm Mã PO, Tên hoặc Mã NCC..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{
              flex: '1 1 240px',
              minWidth: '220px',
              padding: '8px 12px',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              fontSize: '13px',
              backgroundColor: '#fff',
            }}
          />
        </div>

        {/* HÀNG 3: TAB TRẠNG THÁI CÓ ĐẾM SỐ ĐƠN */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '16px',
            borderBottom: '1px solid #e2e8f0',
            paddingBottom: '12px',
          }}
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            const count =
              tab.key === 'ALL'
                ? summary.total_in_period
                : summary.status_counts[tab.key] || 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '999px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid #2563eb' : '1px solid #e2e8f0',
                  backgroundColor: active ? '#eff6ff' : '#fff',
                  color: active ? '#1d4ed8' : '#475569',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>{tab.label}</span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    backgroundColor: active ? '#2563eb' : '#f1f5f9',
                    color: active ? '#fff' : '#475569',
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div
            style={{
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              padding: '10px 14px',
              borderRadius: '6px',
              marginBottom: '14px',
              fontSize: '13px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* BẢNG DANH SÁCH PO */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr
                style={{
                  backgroundColor: '#f8fafc',
                  borderBottom: '2px solid #e2e8f0',
                  textAlign: 'left',
                }}
              >
                <th style={{ padding: '12px' }}>Mã Đơn PO</th>
                <th style={{ padding: '12px' }}>Nhà Cung Cấp</th>
                <th style={{ padding: '12px' }}>Ngày Lập Đơn</th>
                <th style={{ padding: '12px' }}>Dự Kiến (ETA)</th>
                <th style={{ padding: '12px', textAlign: 'right' }}>Tổng Tiền (VND)</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Thanh Toán</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Trạng Thái</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Thao Tác</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
                    Đang tải danh sách Đơn hàng...
                  </td>
                </tr>
              ) : orders.length > 0 ? (
                orders.map((o) => {
                  const payBadge = getPaymentBadge(o.payment_status);
                  const remaining = Number(
                    o.remaining_amount ?? Number(o.total_amount || 0) - Number(o.paid_amount || 0)
                  );
                  return (
                    <tr key={o.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px', fontWeight: 700, color: '#0d56a6', whiteSpace: 'nowrap' }}>
                        {o.display_number}
                      </td>
                      <td style={{ padding: '12px', fontWeight: 600 }}>
                        {o.partner_name || '-'}
                        <br />
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400 }}>
                          {o.partner_code || ''}
                        </span>
                      </td>
                      <td style={{ padding: '12px', whiteSpace: 'nowrap' }}>
                        {formatDateVN(o.order_date)}
                      </td>
                      <td style={{ padding: '12px', whiteSpace: 'nowrap' }}>
                        <div>{formatDateVN(o.expected_date)}</div>
                        {o.is_overdue && (
                          <span
                            style={{
                              display: 'inline-block',
                              marginTop: '3px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#dc2626',
                              backgroundColor: '#fef2f2',
                              padding: '2px 6px',
                              borderRadius: '4px',
                            }}
                          >
                            Quá hạn
                          </span>
                        )}
                      </td>
                      <td
                        style={{
                          padding: '12px',
                          textAlign: 'right',
                          fontWeight: 700,
                          color: '#dc2626',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatCurrency(Number(o.total_amount))}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 600,
                            backgroundColor: payBadge.bg,
                            color: payBadge.color,
                          }}
                        >
                          {payBadge.label}
                        </span>
                        {remaining > 0 && o.status !== 'CANCELLED' && (
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px' }}>
                            Nợ: {formatCurrency(remaining)}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'center' }}>
                        {getStatusBadge(o.status)}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                          <button
                            onClick={() => openDetail(o.id)}
                            disabled={loadingDetail}
                            style={{
                              background: '#f1f5f9',
                              color: '#334155',
                              border: '1px solid #cbd5e1',
                              padding: '6px 12px',
                              borderRadius: '4px',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: 600,
                            }}
                          >
                            Xem
                          </button>

                          {o.status === 'PENDING' && (
                            <Link
                              href={`/purchase-orders/${o.id}/edit`}
                              style={{
                                background: '#eab308',
                                color: '#fff',
                                border: '1px solid #ca8a04',
                                padding: '6px 12px',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                fontSize: '12px',
                                fontWeight: 600,
                                textDecoration: 'none',
                              }}
                            >
                              Sửa
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                    Không có Đơn mua hàng nào khớp với bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* POPUP CHI TIẾT ĐƠN HÀNG */}
      {selectedOrder && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
          }}
        >
          <div
            style={{
              backgroundColor: '#fff',
              width: '100%',
              maxWidth: '800px',
              borderRadius: '10px',
              padding: '24px',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '20px',
                borderBottom: '2px solid #e2e8f0',
                paddingBottom: '12px',
              }}
            >
              <h2 style={{ margin: 0, fontSize: '20px', color: '#0f172a' }}>
                Chi tiết Đơn PO:{' '}
                <span style={{ color: '#0d56a6' }}>{selectedOrder.display_number}</span>
              </h2>
              <button
                onClick={() => setSelectedOrder(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '24px',
                  cursor: 'pointer',
                  color: '#64748b',
                }}
              >
                &times;
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '20px',
                marginBottom: '24px',
                backgroundColor: '#f8fafc',
                padding: '16px',
                borderRadius: '8px',
              }}
            >
              <div>
                <p style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#475569' }}>
                  Nhà Cung Cấp:{' '}
                  <strong style={{ color: '#0f172a' }}>{selectedOrder.partner_name}</strong>
                </p>
                <p style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#475569' }}>
                  Liên hệ: {selectedOrder.contact_person || '-'} - {selectedOrder.phone || ''}
                </p>
              </div>
              <div>
                <p style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#475569' }}>
                  Ngày lập: {formatDateVN(selectedOrder.order_date)}
                </p>
                <p style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#475569' }}>
                  Dự kiến giao (ETA): {formatDateVN(selectedOrder.expected_date)}
                </p>
                <p style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#475569' }}>
                  Trạng thái hiện tại: {getStatusBadge(selectedOrder.status)}
                </p>
              </div>
            </div>

            <h3 style={{ fontSize: '16px', marginBottom: '12px', color: '#334155' }}>
              Danh sách Sản phẩm
            </h3>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '14px',
                marginBottom: '16px',
              }}
            >
              <thead>
                <tr
                  style={{
                    backgroundColor: '#f1f5f9',
                    borderBottom: '1px solid #cbd5e1',
                    textAlign: 'left',
                  }}
                >
                  <th style={{ padding: '10px' }}>SKU</th>
                  <th style={{ padding: '10px' }}>Tên Sản phẩm</th>
                  <th style={{ padding: '10px', textAlign: 'center' }}>SL</th>
                  <th style={{ padding: '10px', textAlign: 'right' }}>Đơn giá</th>
                  <th style={{ padding: '10px', textAlign: 'right' }}>Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {selectedOrder.items?.map((item: any, idx: number) => {
                  const itemTotal = Number(item.quantity) * Number(item.unit_price);
                  return (
                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px', fontWeight: 600 }}>{item.sku}</td>
                      <td style={{ padding: '10px' }}>{item.product_name}</td>
                      <td style={{ padding: '10px', textAlign: 'center' }}>
                        {item.quantity} {item.unit}
                      </td>
                      <td style={{ padding: '10px', textAlign: 'right' }}>
                        {formatCurrency(Number(item.unit_price))}
                      </td>
                      <td
                        style={{
                          padding: '10px',
                          textAlign: 'right',
                          fontWeight: 600,
                          color: '#15803d',
                        }}
                      >
                        {formatCurrency(itemTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '24px' }}>
              <div style={{ width: '300px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '14px',
                    color: '#475569',
                  }}
                >
                  <span>Cộng tiền hàng:</span>
                  <span style={{ fontWeight: 600 }}>
                    {formatCurrency(
                      Number(selectedOrder.total_amount) - Number(selectedOrder.vat_amount || 0)
                    )}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '14px',
                    color: '#475569',
                  }}
                >
                  <span>Thuế GTGT ({selectedOrder.vat_rate || 0}%):</span>
                  <span style={{ fontWeight: 600 }}>
                    {formatCurrency(Number(selectedOrder.vat_amount || 0))}
                  </span>
                </div>
                <div style={{ borderBottom: '1px solid #e2e8f0', margin: '4px 0' }} />
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b' }}>
                    Tổng cộng:
                  </span>
                  <span
                    style={{
                      textAlign: 'right',
                      fontWeight: 700,
                      fontSize: '18px',
                      color: '#dc2626',
                    }}
                  >
                    {formatCurrency(Number(selectedOrder.total_amount))}
                  </span>
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '12px',
                borderTop: '2px solid #e2e8f0',
                paddingTop: '16px',
              }}
            >
              <button
                onClick={() => setSelectedOrder(null)}
                style={{
                  padding: '10px 20px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Đóng
              </button>

              {selectedOrder.status === 'PENDING' && (
                <button
                  onClick={handleApprove}
                  disabled={isApproving}
                  style={{
                    padding: '10px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    background: '#2563eb',
                    color: '#fff',
                    fontWeight: 600,
                    cursor: isApproving ? 'not-allowed' : 'pointer',
                    opacity: isApproving ? 0.7 : 1,
                  }}
                >
                  {isApproving ? 'Đang duyệt...' : 'Duyệt Đơn (Approve)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PurchaseOrdersPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            maxWidth: '1360px',
            margin: '0 auto',
            padding: '24px',
            fontFamily: 'Segoe UI, Arial, sans-serif',
            color: '#64748b',
          }}
        >
          Đang tải trang Quản lý Đơn Mua Hàng...
        </div>
      }
    >
      <PurchaseOrdersContent />
    </Suspense>
  );
}
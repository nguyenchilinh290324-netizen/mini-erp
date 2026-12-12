'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

interface ProductDetail {
  id: number;
  sku: string;
  name: string;
  name_zh?: string;
  specification?: string;
  category?: string;
  supplier_name?: string;
  unit?: string;
  cost_price?: number;
  sell_price?: number;
  stock_quantity?: number;
  image_url?: string;
  images?: string[];
}

interface IndustryGroup {
  code: string;
  name: string;
  prefix: 'EL' | 'TS' | 'AT' | 'AW' | 'MO' | 'PW' | 'TT' | 'EC' | 'IC' | 'OP';
  label: string;
  defaultUnit: string;
}

const INDUSTRY_GROUPS: IndustryGroup[] = [
  { code: '01', name: 'Điện công nghiệp', prefix: 'EL', label: '01. Điện công nghiệp', defaultUnit: 'Cái' },
  { code: '02', name: 'Công cụ và thiết bị', prefix: 'TS', label: '02. Công cụ và thiết bị', defaultUnit: 'Bộ' },
  { code: '03', name: 'Tự động hoá', prefix: 'AT', label: '03. Tự động hoá', defaultUnit: 'Bộ' },
  { code: '04', name: 'Khí nén và thuỷ lực', prefix: 'AW', label: '04. Khí nén và thuỷ lực', defaultUnit: 'Cái' },
  { code: '05', name: 'Vật tư tiêu hao', prefix: 'MO', label: '05. Vật tư tiêu hao', defaultUnit: 'Cuộn' },
  { code: '06', name: 'Bảo hộ lao động', prefix: 'PW', label: '06. Bảo hộ lao động', defaultUnit: 'Đôi' },
  { code: '07', name: 'Dụng cụ và thiết bị thử nghiệm', prefix: 'TT', label: '07. Dụng cụ và thiết bị thử nghiệm', defaultUnit: 'Cái' },
  { code: '08', name: 'Linh kiện điện tử và công nghiệp', prefix: 'EC', label: '08. Linh kiện điện tử và công nghiệp', defaultUnit: 'Cái' },
  { code: '09', name: 'Hoá chất công nghiệp và bôi trơn', prefix: 'IC', label: '09. Hoá chất công nghiệp và bôi trơn', defaultUnit: 'Chai' },
  { code: '10', name: 'Theo đơn đặt hàng', prefix: 'OP', label: '10. Theo đơn đặt hàng', defaultUnit: 'Đơn' },
];

function detectGroup(p: Partial<ProductDetail>): IndustryGroup | undefined {
  const cat = (p.category || '').trim().toLowerCase();
  if (cat) {
    const byCat = INDUSTRY_GROUPS.find(
      (g) =>
        cat === g.label.toLowerCase() ||
        cat === g.name.toLowerCase() ||
        cat.startsWith(`${g.code}.`) ||
        cat.includes(g.name.toLowerCase())
    );
    if (byCat) return byCat;
  }

  const sku = (p.sku || '').trim().toUpperCase();
  if (sku) {
    const parts = sku.split('-');
    const candidate = parts[0] === 'JMT' ? parts[1] : parts[0];
    return INDUSTRY_GROUPS.find((g) => g.prefix === candidate);
  }
  return undefined;
}

function isSkuValidForGroup(sku: string, prefix: string): boolean {
  const clean = sku.trim().toUpperCase();
  const p = prefix.toUpperCase();
  return clean.startsWith(`${p}-`) || clean.startsWith(`JMT-${p}-`);
}

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const productId = params?.id;

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImgIndex, setActiveImgIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  // State sửa nhanh
  const [isEditing, setIsEditing] = useState(false);
  const [editPrefix, setEditPrefix] = useState<string>('EL');
  const [editForm, setEditForm] = useState<ProductDetail | null>(null);
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [newlyUploadedUrls, setNewlyUploadedUrls] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadProduct = async () => {
    if (!productId) return;
    setLoading(true);
    try {
      const res = await fetch('/api/products');
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.products || [];
      const found = list.find((item: any) => String(item.id) === String(productId));

      if (found) {
        const imgs: string[] =
          Array.isArray(found.images) && found.images.length > 0
            ? found.images.slice(0, 8)
            : found.image_url
            ? [found.image_url]
            : [];
        const grp = detectGroup(found);
        const normalized: ProductDetail = {
          ...found,
          category: found.category || grp?.label || '',
          supplier_name: found.supplier_name || '',
          images: imgs,
          image_url: imgs[0] || found.image_url || '',
        };
        setProduct(normalized);
        setEditPrefix(grp?.prefix || 'EL');
        setActiveImgIndex(0);
      } else {
        setProduct(null);
      }
    } catch (err) {
      console.error('Lỗi tải chi tiết sản phẩm:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadSuppliers = async () => {
    try {
      const res = await fetch('/api/suppliers');
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.suppliers || [];
      const names: string[] = list
        .map((s: any) => String(s.name || s.company_name || '').trim())
        .filter((n: string): n is string => Boolean(n));
      setSupplierOptions(Array.from(new Set(names)));
    } catch {
      // Bỏ qua nếu chưa có module suppliers
    }
  };

  useEffect(() => {
    loadProduct();
    loadSuppliers();
  }, [productId]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    if (product.images && product.images.length > 0) return product.images.slice(0, 8);
    return product.image_url ? [product.image_url] : [];
  }, [product]);

  const detectedGroup = useMemo(() => {
    if (!product) return undefined;
    return detectGroup(product);
  }, [product]);

  const startEditing = () => {
    if (!product) return;
    const grp = detectGroup(product) || INDUSTRY_GROUPS[0];
    setEditPrefix(grp.prefix);
    setEditForm({
      ...product,
      category: product.category || grp.label,
      images: [...galleryImages],
      image_url: galleryImages[0] || '',
    });
    setManualImageUrl('');
    setNewlyUploadedUrls([]);
    setIsEditing(true);
  };

  const cancelEditing = async () => {
    if (newlyUploadedUrls.length > 0) {
      await Promise.all(
        newlyUploadedUrls.map((url) =>
          fetch(`/api/upload?url=${encodeURIComponent(url)}`, { method: 'DELETE' }).catch(() => {})
        )
      );
    }
    setNewlyUploadedUrls([]);
    setEditForm(null);
    setIsEditing(false);
  };

  const handleEditGroupChange = (newPrefix: string) => {
    setEditPrefix(newPrefix);
    const grp = INDUSTRY_GROUPS.find((g) => g.prefix === newPrefix);
    if (!grp || !editForm) return;

    setEditForm({
      ...editForm,
      category: grp.label,
    });
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!editForm) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const currentImgs = editForm.images || [];
    const remaining = 8 - currentImgs.length;
    if (remaining <= 0) {
      alert('Tối đa 8 ảnh cho mỗi sản phẩm.');
      return;
    }

    setUploadingImage(true);
    try {
      const uploaded: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok && data.url) {
          uploaded.push(data.url);
        } else {
          alert(data.error || `Không thể tải ảnh ${file.name}`);
        }
      }

      if (uploaded.length > 0) {
        setNewlyUploadedUrls((prev) => [...prev, ...uploaded]);
        const nextImgs = [...currentImgs, ...uploaded].slice(0, 8);
        setEditForm({
          ...editForm,
          images: nextImgs,
          image_url: nextImgs[0] || '',
        });
      }
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddManualUrl = () => {
    if (!editForm || !manualImageUrl.trim()) return;
    const currentImgs = editForm.images || [];
    if (currentImgs.length >= 8) {
      alert('Tối đa 8 ảnh cho mỗi sản phẩm.');
      return;
    }
    const nextImgs = Array.from(new Set([...currentImgs, manualImageUrl.trim()])).slice(0, 8);
    setEditForm({
      ...editForm,
      images: nextImgs,
      image_url: nextImgs[0] || '',
    });
    setManualImageUrl('');
  };

  const handleRemoveImage = async (idx: number) => {
    if (!editForm) return;
    const currentImgs = editForm.images || [];
    const targetUrl = currentImgs[idx];
    if (targetUrl && newlyUploadedUrls.includes(targetUrl)) {
      await fetch(`/api/upload?url=${encodeURIComponent(targetUrl)}`, { method: 'DELETE' }).catch(() => {});
      setNewlyUploadedUrls((prev) => prev.filter((u) => u !== targetUrl));
    }
    const nextImgs = currentImgs.filter((_, i) => i !== idx);
    setEditForm({
      ...editForm,
      images: nextImgs,
      image_url: nextImgs[0] || '',
    });
  };

  const handleSetPrimaryImage = (idx: number) => {
    if (!editForm || idx === 0) return;
    const currentImgs = editForm.images || [];
    const chosen = currentImgs[idx];
    const nextImgs = [chosen, ...currentImgs.filter((_, i) => i !== idx)];
    setEditForm({
      ...editForm,
      images: nextImgs,
      image_url: nextImgs[0] || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm) return;

    const grp = INDUSTRY_GROUPS.find((g) => g.prefix === editPrefix) || INDUSTRY_GROUPS[0];
    const cleanSku = (editForm.sku || '').trim().toUpperCase();

    if (!isSkuValidForGroup(cleanSku, grp.prefix)) {
      alert(
        `Mã SKU "${cleanSku}" không khớp nhóm ${grp.label}. Vui lòng dùng tiền tố "${grp.prefix}-" hoặc "JMT-${grp.prefix}-".`
      );
      return;
    }

    setSaving(true);
    try {
      const imgs = (editForm.images || []).slice(0, 8);
      const payload = {
        ...editForm,
        sku: cleanSku,
        category: grp.label,
        image_url: imgs[0] || '',
        images: imgs,
      };

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json();
        alert(err.error || 'Lỗi lưu sản phẩm');
        return;
      }

      setNewlyUploadedUrls([]);
      setIsEditing(false);
      setEditForm(null);
      await loadProduct();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!product?.id || !confirm('Bạn có chắc chắn muốn xoá sản phẩm này?')) return;
    await fetch(`/api/products?id=${product.id}`, { method: 'DELETE' });
    router.push('/products');
  };

  if (loading) {
    return (
      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '32px', fontFamily: 'Segoe UI, Arial, sans-serif' }}>
        Đang tải chi tiết sản phẩm...
      </div>
    );
  }

  if (!product) {
    return (
      <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '32px', fontFamily: 'Segoe UI, Arial, sans-serif' }}>
        <p style={{ color: '#475569' }}>Không tìm thấy sản phẩm có mã ID #{productId}.</p>
        <Link href="/products" style={{ color: '#0d56a6', fontWeight: 600 }}>
          ← Quay lại danh mục hàng hoá
        </Link>
      </div>
    );
  }

  const currentMainImg = galleryImages[activeImgIndex] || galleryImages[0] || '';
  const activeEditGroup = INDUSTRY_GROUPS.find((g) => g.prefix === editPrefix) || INDUSTRY_GROUPS[0];
  const editSkuValid = editForm ? isSkuValidForGroup(editForm.sku, activeEditGroup.prefix) : true;

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px', fontFamily: 'Segoe UI, Arial, sans-serif' }}>
      {/* THANH ĐIỀU HƯỚNG */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <Link href="/products" style={{ color: '#0d56a6', fontWeight: 600, textDecoration: 'none', fontSize: '14px' }}>
          ← Quay lại Danh mục Hàng hoá
        </Link>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={isEditing ? cancelEditing : startEditing}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: isEditing ? '#f1f5f9' : '#0d56a6',
              color: isEditing ? '#0f172a' : '#ffffff',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            {isEditing ? 'Huỷ chỉnh sửa' : '✏️ Sửa nhanh sản phẩm'}
          </button>

          <button
            type="button"
            onClick={handleDeleteProduct}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #fecaca',
              backgroundColor: '#fef2f2',
              color: '#dc2626',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            Xoá sản phẩm
          </button>
        </div>
      </div>

      {/* KHỐI THÔNG TIN CHI TIẾT */}
      <div style={{ backgroundColor: '#ffffff', borderRadius: '10px', padding: '24px', boxShadow: '0 1px 4px rgba(0,0,0,0.08)', display: 'grid', gridTemplateColumns: 'minmax(280px, 420px) 1fr', gap: '28px' }}>
        {/* CỘT ẢNH */}
        <div>
          <div
            onClick={() => currentMainImg && setZoomed((z) => !z)}
            style={{
              height: '320px',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              backgroundColor: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              cursor: currentMainImg ? 'zoom-in' : 'default',
              position: 'relative',
            }}
            title={currentMainImg ? 'Bấm để phóng to / thu nhỏ' : undefined}
          >
            {currentMainImg ? (
              <img
                src={currentMainImg}
                alt={product.name}
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain',
                  transform: zoomed ? 'scale(1.65)' : 'scale(1)',
                  transition: 'transform 0.2s ease',
                }}
              />
            ) : (
              <span style={{ color: '#94a3b8', fontSize: '13px' }}>Chưa có hình ảnh R2</span>
            )}
          </div>

          {galleryImages.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
              {galleryImages.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  onClick={() => {
                    setActiveImgIndex(i);
                    setZoomed(false);
                  }}
                  style={{
                    width: '56px',
                    height: '56px',
                    padding: '2px',
                    borderRadius: '6px',
                    border: i === activeImgIndex ? '2px solid #0d56a6' : '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    cursor: 'pointer',
                  }}
                >
                  <img src={img} alt={`Thumb ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* CỘT THÔNG TIN */}
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
            <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '14px', backgroundColor: '#f1f5f9', padding: '4px 10px', borderRadius: '6px', color: '#0f172a' }}>
              {product.sku}
            </span>

            {detectedGroup ? (
              <span style={{ fontSize: '13px', fontWeight: 600, backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '4px 12px', borderRadius: '999px' }}>
                [{detectedGroup.prefix}] {detectedGroup.label}
              </span>
            ) : (
              <span style={{ fontSize: '13px', fontWeight: 600, backgroundColor: '#fef3c7', color: '#92400e', padding: '4px 12px', borderRadius: '999px' }}>
                {product.category || 'Chưa phân loại'}
              </span>
            )}
          </div>

          <h1 style={{ margin: '0 0 8px 0', fontSize: '22px', fontWeight: 700, color: '#0f172a' }}>
            {product.name}
          </h1>
          {product.name_zh && (
            <p style={{ margin: '0 0 16px 0', fontSize: '15px', color: '#0d56a6', fontWeight: 500 }}>
              {product.name_zh}
            </p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', borderTop: '1px solid #f1f5f9', paddingTop: '16px', fontSize: '14px' }}>
            <div>
              <span style={{ color: '#64748b' }}>Quy cách:</span>{' '}
              <strong style={{ color: '#1e293b' }}>{product.specification || '-'}</strong>
            </div>
            <div>
              <span style={{ color: '#64748b' }}>Đơn vị tính:</span>{' '}
              <strong style={{ color: '#1e293b' }}>{product.unit || 'Cái'}</strong>
            </div>
            <div>
              <span style={{ color: '#64748b' }}>Nhà cung cấp:</span>{' '}
              <strong style={{ color: '#92400e' }}>{product.supplier_name || '-'}</strong>
            </div>
            <div>
              <span style={{ color: '#64748b' }}>
                {detectedGroup?.prefix === 'OP' ? 'Số lượng đặt đơn:' : 'Tồn kho hiện tại:'}
              </span>{' '}
              <strong style={{ color: '#0f172a' }}>{Number(product.stock_quantity || 0).toLocaleString('vi-VN')}</strong>
            </div>
            <div>
              <span style={{ color: '#64748b' }}>Giá vốn:</span>{' '}
              <strong style={{ color: '#334155' }}>{Number(product.cost_price || 0).toLocaleString('vi-VN')} VNĐ</strong>
            </div>
            <div>
              <span style={{ color: '#64748b' }}>Giá bán:</span>{' '}
              <strong style={{ color: '#15803d', fontSize: '15px' }}>{Number(product.sell_price || 0).toLocaleString('vi-VN')} VNĐ</strong>
            </div>
          </div>

          {/* DANH SÁCH LINK R2 */}
          {galleryImages.length > 0 && (
            <div style={{ marginTop: '20px', padding: '12px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                Link hình ảnh R2 ({galleryImages.length}/8):
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {galleryImages.map((url, i) => (
                  <div key={`${url}-${i}`} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      readOnly
                      value={url}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      style={{ flex: 1, fontSize: '12px', fontFamily: 'monospace', padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff' }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(url);
                        alert('Đã sao chép link ảnh R2!');
                      }}
                      style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Copy
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FORM SỬA NHANH CHUẨN 10 NHÓM NGÀNH */}
      {isEditing && editForm && (
        <div style={{ marginTop: '24px', backgroundColor: '#ffffff', borderRadius: '10px', padding: '24px', boxShadow: '0 2px 8px rgba(0,0,0,0.1)', border: '1px solid #bfdbfe' }}>
          <h2 style={{ marginTop: 0, marginBottom: '16px', fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
            Chỉnh sửa thông tin sản phẩm (Chuẩn 10 nhóm ngành)
          </h2>

          <form onSubmit={handleSaveEdit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            <div style={{ gridColumn: 'span 2' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                Nhóm ngành (10 nhóm chuẩn) *
              </label>
              <select
                value={editPrefix}
                onChange={(e) => handleEditGroupChange(e.target.value)}
                style={{ width: '100%', padding: '9px 10px', border: '1.5px solid #93c5fd', borderRadius: '6px', fontWeight: 600, backgroundColor: '#f8fafc' }}
              >
                {INDUSTRY_GROUPS.map((g) => (
                  <option key={g.prefix} value={g.prefix}>
                    {g.label} — Tiền tố SKU: {g.prefix}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <label style={{ fontSize: '13px', fontWeight: 600 }}>Mã SKU *</label>
                <span style={{ fontSize: '11px', fontWeight: 700, color: editSkuValid ? '#15803d' : '#dc2626' }}>
                  {editSkuValid ? `✓ Khớp ${activeEditGroup.prefix}` : `⚠ Cần ${activeEditGroup.prefix}-`}
                </span>
              </div>
              <input
                required
                value={editForm.sku}
                onChange={(e) => setEditForm({ ...editForm, sku: e.target.value.toUpperCase() })}
                style={{ width: '100%', padding: '8px 10px', border: editSkuValid ? '1px solid #cbd5e1' : '1.5px solid #ef4444', borderRadius: '6px', fontWeight: 700 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Đơn vị tính</label>
              <input
                value={editForm.unit || ''}
                onChange={(e) => setEditForm({ ...editForm, unit: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div style={{ gridColumn: 'span 2' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tên Hàng Hoá *</label>
              <input
                required
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tên Tiếng Trung</label>
              <input
                value={editForm.name_zh || ''}
                onChange={(e) => setEditForm({ ...editForm, name_zh: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Quy cách</label>
              <input
                value={editForm.specification || ''}
                onChange={(e) => setEditForm({ ...editForm, specification: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Nhà cung cấp</label>
              <input
                list="detail-supplier-list"
                value={editForm.supplier_name || ''}
                onChange={(e) => setEditForm({ ...editForm, supplier_name: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
              <datalist id="detail-supplier-list">
                {supplierOptions.map((sup) => (
                  <option key={sup} value={sup} />
                ))}
              </datalist>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tồn kho / Số lượng</label>
              <input
                type="number"
                value={editForm.stock_quantity ?? 0}
                onChange={(e) => setEditForm({ ...editForm, stock_quantity: Number(e.target.value) })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Giá vốn (VNĐ)</label>
              <input
                type="number"
                value={editForm.cost_price ?? 0}
                onChange={(e) => setEditForm({ ...editForm, cost_price: Number(e.target.value) })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Giá bán (VNĐ)</label>
              <input
                type="number"
                value={editForm.sell_price ?? 0}
                onChange={(e) => setEditForm({ ...editForm, sell_price: Number(e.target.value) })}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
              />
            </div>

            {/* QUẢN LÝ ẢNH R2 (TỐI ĐA 8 ẢNH) */}
            <div style={{ gridColumn: 'span 2', backgroundColor: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700 }}>
                  Hình ảnh R2 ({(editForm.images || []).length}/8 ảnh)
                </span>
                {(editForm.images || []).length < 8 && (
                  <label style={{ backgroundColor: '#0d56a6', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                    {uploadingImage ? 'Đang tải...' : '+ Tải ảnh lên R2'}
                    <input type="file" accept="image/*" multiple onChange={handleUploadImages} style={{ display: 'none' }} disabled={uploadingImage} />
                  </label>
                )}
              </div>

              {(editForm.images || []).length < 8 && (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                  <input
                    type="text"
                    placeholder="Dán link ảnh R2 (https://erp-cdn.sayda.vn/...)"
                    value={manualImageUrl}
                    onChange={(e) => setManualImageUrl(e.target.value)}
                    style={{ flex: 1, padding: '6px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#fff' }}
                  />
                  <button
                    type="button"
                    onClick={handleAddManualUrl}
                    style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 600, backgroundColor: '#e2e8f0', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                  >
                    Thêm link
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(editForm.images || []).map((url, idx) => (
                  <div key={`${url}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: '#fff', padding: '8px', borderRadius: '6px', border: idx === 0 ? '1.5px solid #0d56a6' : '1px solid #e2e8f0' }}>
                    <img src={url} alt={`Ảnh ${idx + 1}`} style={{ width: '40px', height: '40px', objectFit: 'contain' }} />
                    <input
                      type="text"
                      readOnly
                      value={url}
                      style={{ flex: 1, fontSize: '12px', fontFamily: 'monospace', padding: '4px 8px', borderRadius: '4px', border: '1px solid #e2e8f0', backgroundColor: '#f8fafc' }}
                    />
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryImage(idx)}
                        style={{ padding: '4px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '4px', cursor: 'pointer' }}
                      >
                        Ảnh chính
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(idx)}
                      style={{ padding: '4px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      Xoá
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ gridColumn: 'span 2', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" onClick={cancelEditing} style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', cursor: 'pointer' }}>
                Huỷ
              </button>
              <button type="submit" disabled={saving} style={{ padding: '9px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#0d56a6', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
                {saving ? 'Đang lưu...' : 'Lưu cập nhật'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

interface ProductDetail {
  id: number;
  sku: string;
  name: string;
  name_zh: string;
  specification: string;
  category: string;
  supplier_name: string;
  unit: string;
  cost_price: number;
  sell_price: number;
  stock_quantity: number;
  image_url: string;
  images: string[];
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

function detectIndustryGroup(p: Partial<ProductDetail>): IndustryGroup | undefined {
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

function isSkuMatchingPrefix(sku: string, prefix: string): boolean {
  const clean = sku.trim().toUpperCase();
  const p = prefix.trim().toUpperCase();
  if (p === 'OP') return clean.length > 0; // Nhóm 10: tự chọn tiền tố
  return clean.startsWith(`${p}-`) || clean.startsWith(`JMT-${p}-`);
}

function generateNextAvailableSku(prefix: string, existingSkus: string[]): string {
  const p = (prefix || 'OP').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OP';
  const regex = new RegExp(`^(?:JMT-)?${p}-(?:[A-Z0-9]+-)?(\\d+)$`, 'i');
  const existingSet = new Set(existingSkus.map((s) => s.trim().toUpperCase()));
  let maxNum = 0;

  for (const s of existingSkus) {
    const match = s.trim().match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }

  let candidateNum = maxNum + 1;
  let candidateSku = `${p}-${String(candidateNum).padStart(4, '0')}`;
  while (existingSet.has(candidateSku)) {
    candidateNum += 1;
    candidateSku = `${p}-${String(candidateNum).padStart(4, '0')}`;
  }
  return candidateSku;
}

export default function ProductDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [allExistingSkus, setAllExistingSkus] = useState<string[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [loading, setLoading] = useState(true);

  const [isEditing, setIsEditing] = useState(false);
  const [selectedGroupPrefix, setSelectedGroupPrefix] = useState<string>('EL');
  const [customOpPrefix, setCustomOpPrefix] = useState<string>('OP');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [newlyUploadedUrls, setNewlyUploadedUrls] = useState<string[]>([]);
  const [formData, setFormData] = useState<ProductDetail | null>(null);

  const loadProductDetail = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/products?id=${id}`, { cache: 'no-store' });
      if (!res.ok) {
        setProduct(null);
        setFormData(null);
        setTransactions([]);
        return;
      }
      const data = await res.json();
      const rawProduct = data?.product ?? (Array.isArray(data) ? data[0] : null);

      if (rawProduct) {
        const imgs: string[] =
          Array.isArray(rawProduct.images) && rawProduct.images.length > 0
            ? rawProduct.images.slice(0, 8)
            : rawProduct.image_url
            ? [rawProduct.image_url]
            : [];

        const grp = detectIndustryGroup(rawProduct);
        const normalized: ProductDetail = {
          id: Number(rawProduct.id),
          sku: rawProduct.sku || '',
          name: rawProduct.name || '',
          name_zh: rawProduct.name_zh || '',
          specification: rawProduct.specification || rawProduct.specifications || '',
          category: rawProduct.category || grp?.label || '',
          supplier_name: rawProduct.supplier_name || '',
          unit: rawProduct.unit || 'Cái',
          cost_price: Number(rawProduct.cost_price || 0),
          sell_price: Number(rawProduct.sell_price || 0),
          stock_quantity: Number(rawProduct.stock_quantity || 0),
          image_url: imgs[0] || rawProduct.image_url || '',
          images: imgs,
        };

        setProduct(normalized);
        setFormData(normalized);
        setSelectedGroupPrefix(grp?.prefix || 'EL');
        setSelectedImageIndex(0);
      } else {
        setProduct(null);
        setFormData(null);
      }
      setTransactions(Array.isArray(data?.transactions) ? data.transactions : []);
    } catch (err) {
      console.error('Lỗi tải chi tiết sản phẩm:', err);
      setProduct(null);
      setFormData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetch('/api/products', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.products || [];
        const skus: string[] = list
          .map((item: any) => String(item.sku || '').trim().toUpperCase())
          .filter((s: string): s is string => Boolean(s));
        setAllExistingSkus(Array.from(new Set<string>(skus)));
      })
      .catch(() => {});

    fetch('/api/suppliers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.suppliers || [];
        const names: string[] = list
          .map((s: any) => String(s.name || s.company_name || '').trim())
          .filter((name: string): name is string => Boolean(name));
        setSupplierOptions(Array.from(new Set<string>(names)).sort());
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadProductDetail();
  }, [loadProductDetail]);

  const images: string[] = product?.images || [];
  const detectedGroup = useMemo(
    () => (product ? detectIndustryGroup(product) : undefined),
    [product]
  );

  const handlePrevImage = useCallback(() => {
    if (images.length <= 1) return;
    setIsZoomed(false);
    setSelectedImageIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  const handleNextImage = useCallback(() => {
    if (images.length <= 1) return;
    setIsZoomed(false);
    setSelectedImageIndex((prev) => (prev + 1) % images.length);
  }, [images.length]);

  useEffect(() => {
    if (!isLightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsLightboxOpen(false);
        setIsZoomed(false);
      } else if (e.key === 'ArrowLeft') {
        handlePrevImage();
      } else if (e.key === 'ArrowRight') {
        handleNextImage();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLightboxOpen, handlePrevImage, handleNextImage]);

  const handleStartEdit = () => {
    if (!product) return;
    const grp = detectIndustryGroup(product) || INDUSTRY_GROUPS[0];
    setSelectedGroupPrefix(grp.prefix);
    if (grp.prefix === 'OP') {
      setCustomOpPrefix((product.sku || '').split('-')[0]?.toUpperCase() || 'OP');
    } else {
      setCustomOpPrefix('OP');
    }
    setFormData({
      ...product,
      category: grp.label,
      images: [...product.images].slice(0, 8),
    });
    setManualImageUrl('');
    setNewlyUploadedUrls([]);
    setIsEditing(true);
  };

  const handleCancelEdit = async () => {
    if (newlyUploadedUrls.length > 0) {
      await Promise.all(
        newlyUploadedUrls.map((url) =>
          fetch(`/api/upload?url=${encodeURIComponent(url)}`, { method: 'DELETE' }).catch(() => {})
        )
      );
    }
    setNewlyUploadedUrls([]);
    setFormData(product);
    setIsEditing(false);
  };

  const handleGroupChange = (newPrefix: string) => {
    setSelectedGroupPrefix(newPrefix);
    const grp = INDUSTRY_GROUPS.find((g) => g.prefix === newPrefix);
    if (!grp || !formData) return;

    const otherSkus = allExistingSkus.filter((s) => s !== product?.sku?.toUpperCase());
    const prefixToUse = grp.prefix === 'OP' ? (customOpPrefix.trim() || 'OP') : grp.prefix;
    setFormData((prev) => {
      if (!prev) return prev;
      const nextSku = isSkuMatchingPrefix(prev.sku, grp.prefix)
        ? prev.sku
        : generateNextAvailableSku(prefixToUse, otherSkus);
      return {
        ...prev,
        category: grp.label,
        sku: nextSku,
      };
    });
  };

  const handleGenerateNewSku = () => {
    if (!formData) return;
    const grp = INDUSTRY_GROUPS.find((g) => g.prefix === selectedGroupPrefix) || INDUSTRY_GROUPS[0];
    const prefixToUse = grp.prefix === 'OP' ? (customOpPrefix.trim() || 'OP') : grp.prefix;
    const otherSkus = allExistingSkus.filter(
      (s) => s !== product?.sku?.toUpperCase() && s !== formData.sku?.trim().toUpperCase()
    );
    const nextSku = generateNextAvailableSku(prefixToUse, otherSkus);
    setFormData({ ...formData, sku: nextSku });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!formData) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = 8 - formData.images.length;
    if (remainingSlots <= 0) {
      alert('Đã đạt tối đa 8 ảnh cho sản phẩm này!');
      return;
    }

    const filesToUpload = files.slice(0, remainingSlots);
    setUploadingImage(true);

    try {
      const uploadedUrls: string[] = [];
      for (const file of filesToUpload) {
        const form = new FormData();
        form.append('file', file);
        const res = await fetch('/api/upload', { method: 'POST', body: form });
        const data = await res.json();
        if (res.ok && data.url) {
          uploadedUrls.push(data.url);
        } else {
          alert(data.message || data.error || `Lỗi tải ảnh ${file.name} lên R2`);
        }
      }

      if (uploadedUrls.length > 0) {
        setNewlyUploadedUrls((prev) => [...prev, ...uploadedUrls]);
        setFormData((prev) => {
          if (!prev) return prev;
          const nextImages = [...prev.images, ...uploadedUrls].slice(0, 8);
          return {
            ...prev,
            images: nextImages,
            image_url: nextImages[0] || '',
          };
        });
      }
    } catch {
      alert('Không thể kết nối API upload R2');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddManualUrl = () => {
    if (!formData) return;
    const url = manualImageUrl.trim();
    if (!url) return;
    if (formData.images.length >= 8) {
      alert('Đã đạt tối đa 8 ảnh!');
      return;
    }
    setFormData((prev) => {
      if (!prev) return prev;
      const nextImages = Array.from(new Set([...prev.images, url])).slice(0, 8);
      return {
        ...prev,
        images: nextImages,
        image_url: nextImages[0] || '',
      };
    });
    setManualImageUrl('');
  };

  const handleRemoveImage = async (index: number) => {
    if (!formData) return;
    const targetUrl = formData.images[index];
    if (targetUrl && newlyUploadedUrls.includes(targetUrl)) {
      await fetch(`/api/upload?url=${encodeURIComponent(targetUrl)}`, { method: 'DELETE' }).catch(() => {});
      setNewlyUploadedUrls((prev) => prev.filter((u) => u !== targetUrl));
    }

    setFormData((prev) => {
      if (!prev) return prev;
      const nextImages = prev.images.filter((_, i) => i !== index);
      return {
        ...prev,
        images: nextImages,
        image_url: nextImages[0] || '',
      };
    });
  };

  const handleSetMainImage = (index: number) => {
    if (!formData || index === 0) return;
    setFormData((prev) => {
      if (!prev) return prev;
      const selected = prev.images[index];
      const nextImages = [selected, ...prev.images.filter((_, i) => i !== index)];
      return {
        ...prev,
        images: nextImages,
        image_url: nextImages[0] || '',
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData) return;

    const activeGrp = INDUSTRY_GROUPS.find((g) => g.prefix === selectedGroupPrefix) || INDUSTRY_GROUPS[0];
    const cleanSku = formData.sku.trim().toUpperCase();

    if (!isSkuMatchingPrefix(cleanSku, activeGrp.prefix)) {
      alert(
        `Mã SKU "${cleanSku}" chưa đúng chuẩn nhóm ${activeGrp.label}.\nVui lòng dùng tiền tố "${activeGrp.prefix}-" hoặc "JMT-${activeGrp.prefix}-".`
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...formData,
        sku: cleanSku,
        category: activeGrp.label,
        image_url: formData.images[0] || '',
        images: formData.images.slice(0, 8),
      };

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setNewlyUploadedUrls([]);
        setIsEditing(false);
        await loadProductDetail();
      } else {
        const err = await res.json();
        alert(err.error || 'Lỗi khi lưu thay đổi');
      }
    } catch {
      alert('Lỗi kết nối máy chủ');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', fontFamily: 'Segoe UI, sans-serif', color: '#64748b' }}>
        Đang tải chi tiết sản phẩm...
      </div>
    );
  }

  if (!product || !formData) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', fontFamily: 'Segoe UI, sans-serif' }}>
        <h2>Không tìm thấy sản phẩm hoặc lỗi kết nối.</h2>
        <Link href="/products" style={{ color: '#0d56a6', fontWeight: 600 }}>
          ← Quay lại Danh mục Hàng hoá
        </Link>
      </div>
    );
  }

  const displayImages = isEditing ? formData.images : images;
  const activeImage = displayImages[selectedImageIndex] || displayImages[0] || '';
  const costPrice = Number(product.cost_price || 0);
  const sellPrice = Number(product.sell_price || 0);
  const stockQty = Number(product.stock_quantity || 0);
  const profit = sellPrice - costPrice;
  const margin = sellPrice > 0 ? ((profit / sellPrice) * 100).toFixed(1) : '0';

  const activeEditGroup = INDUSTRY_GROUPS.find((g) => g.prefix === selectedGroupPrefix) || INDUSTRY_GROUPS[0];
  const isEditSkuValid = isSkuMatchingPrefix(formData.sku, activeEditGroup.prefix);

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', padding: '24px', fontFamily: 'Segoe UI, sans-serif' }}>
      <div style={{ marginBottom: '20px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Link href="/products" style={{ textDecoration: 'none', color: '#0d56a6', fontSize: '14px', fontWeight: 600 }}>
            ← Quay lại Danh mục Hàng hoá
          </Link>
          <span style={{ color: '#cbd5e1' }}>/</span>
          <span style={{ color: '#0f172a', fontSize: '14px', fontWeight: 600 }}>
            {isEditing ? 'Đang chỉnh sửa Sản phẩm' : 'Chi tiết Sản phẩm'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          {!isEditing ? (
            <button
              type="button"
              onClick={handleStartEdit}
              style={{
                backgroundColor: '#0d56a6',
                color: '#ffffff',
                border: 'none',
                padding: '9px 18px',
                borderRadius: '6px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
              }}
            >
              ✏️ Chỉnh sửa nhanh & Ảnh R2
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={saving}
                style={{
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  border: '1px solid #cbd5e1',
                  padding: '9px 16px',
                  borderRadius: '6px',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Huỷ
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || uploadingImage}
                style={{
                  backgroundColor: '#10b981',
                  color: '#ffffff',
                  border: 'none',
                  padding: '9px 20px',
                  borderRadius: '6px',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving ? '⏳ Đang lưu...' : '💾 Lưu thay đổi'}
              </button>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '420px 1fr', gap: '32px', backgroundColor: '#ffffff', padding: '32px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        <div>
          <div
            onClick={() => {
              if (!isEditing && activeImage) {
                setIsZoomed(false);
                setIsLightboxOpen(true);
              }
            }}
            title={!isEditing && activeImage ? 'Bấm để phóng to ảnh' : ''}
            style={{
              position: 'relative',
              width: '100%',
              height: '400px',
              borderRadius: '8px',
              overflow: 'hidden',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              marginBottom: '14px',
              cursor: !isEditing && activeImage ? 'zoom-in' : 'default',
            }}
          >
            {activeImage ? (
              <>
                <img
                  src={activeImage}
                  alt={product.name}
                  style={{ width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#ffffff' }}
                />
                {!isEditing && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '10px',
                      right: '10px',
                      backgroundColor: 'rgba(15, 23, 42, 0.72)',
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 600,
                      padding: '5px 10px',
                      borderRadius: '6px',
                    }}
                  >
                    🔍 Bấm để phóng to
                  </span>
                )}
              </>
            ) : (
              <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: '14px' }}>
                Chưa có hình ảnh sản phẩm
              </div>
            )}
          </div>

          {displayImages.length > 0 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                {displayImages.map((img, idx) => (
                  <div
                    key={idx}
                    onClick={() => setSelectedImageIndex(idx)}
                    style={{
                      position: 'relative',
                      height: '82px',
                      borderRadius: '6px',
                      border: selectedImageIndex === idx ? '2px solid #0d56a6' : '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      overflow: 'hidden',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: selectedImageIndex === idx ? '0 0 0 2px rgba(13,86,166,0.15)' : 'none',
                    }}
                  >
                    <img
                      src={img}
                      alt={`Ảnh ${idx + 1}`}
                      style={{ width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#ffffff' }}
                    />
                    {idx === 0 && (
                      <span style={{ position: 'absolute', top: '2px', left: '2px', backgroundColor: '#0d56a6', color: '#fff', fontSize: '9px', fontWeight: 700, padding: '1px 4px', borderRadius: '3px' }}>
                        Chính
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: '10px', textAlign: 'center', fontSize: '12px', color: '#64748b' }}>
                Đang xem ảnh <strong>{Math.min(selectedImageIndex + 1, displayImages.length)}</strong> / {displayImages.length} (Tối đa 8 ảnh) • ĐVT:{' '}
                <strong style={{ color: '#0f172a' }}>{isEditing ? formData.unit : product.unit || 'Cái'}</strong>
              </div>
            </>
          )}
        </div>

        {isEditing ? (
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Nhóm Ngành Hàng Hoá (10 nhóm chuẩn) *
                </label>
                <select
                  value={selectedGroupPrefix}
                  onChange={(e) => handleGroupChange(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 10px',
                    border: '1.5px solid #93c5fd',
                    borderRadius: '6px',
                    fontSize: '14px',
                    fontWeight: 600,
                    backgroundColor: '#f8fafc',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  {INDUSTRY_GROUPS.map((g) => (
                    <option key={g.prefix} value={g.prefix}>
                      {g.prefix === 'OP'
                        ? `${g.label} — Tiền tố SKU: Tự chọn`
                        : `${g.label} — Tiền tố SKU: ${g.prefix}`}
                    </option>
                  ))}
                </select>
              </div>

              {selectedGroupPrefix === 'OP' && (
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#0d56a6' }}>
                    Tiền tố SKU tự chọn (Nhóm 10 — VD: OP, KH, DA, VIP...)
                  </label>
                  <input
                    value={customOpPrefix}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                      setCustomOpPrefix(val);
                    }}
                    placeholder="VD: KH, DA, VIP..."
                    maxLength={10}
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #93c5fd', borderRadius: '6px', fontSize: '14px', fontWeight: 700, textTransform: 'uppercase' }}
                  />
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Mã SKU *</label>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: isEditSkuValid ? '#15803d' : '#dc2626' }}>
                    {activeEditGroup.prefix === 'OP'
                      ? '✓ Tự chọn tiền tố (Nhóm 10)'
                      : isEditSkuValid
                      ? `✓ Khớp ${activeEditGroup.prefix}`
                      : `⚠ Cần ${activeEditGroup.prefix}-`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    required
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value.toUpperCase() })}
                    placeholder={
                      activeEditGroup.prefix === 'OP'
                        ? `VD: ${customOpPrefix || 'OP'}-0001`
                        : `VD: ${activeEditGroup.prefix}-0001`
                    }
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      border: isEditSkuValid ? '1px solid #cbd5e1' : '1.5px solid #ef4444',
                      borderRadius: '6px',
                      fontSize: '14px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleGenerateNewSku}
                    style={{
                      padding: '0 10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      backgroundColor: '#eff6ff',
                      color: '#0d56a6',
                      border: '1px solid #bfdbfe',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                    title="Gợi ý mã SKU mới tiếp theo theo nhóm ngành"
                  >
                    ⚡ SKU mới
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Đơn vị tính (ĐVT)
                </label>
                <input
                  value={formData.unit}
                  onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Tên Hàng Hoá (Tiếng Việt) *
                </label>
                <input
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Phân Loại Chuẩn (Lưu DB)
                </label>
                <input
                  readOnly
                  value={activeEditGroup.label}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: '6px', fontSize: '14px', backgroundColor: '#f8fafc', color: '#475569' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Nhà Cung Cấp (Supplier)
                </label>
                <input
                  list="detail-supplier-suggestions"
                  value={formData.supplier_name}
                  onChange={(e) => setFormData({ ...formData, supplier_name: e.target.value })}
                  placeholder="Chọn hoặc nhập tên nhà cung cấp..."
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
                <datalist id="detail-supplier-suggestions">
                  {supplierOptions.map((sup) => (
                    <option key={sup} value={sup} />
                  ))}
                </datalist>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Tên Tiếng Trung (中文名称)
                </label>
                <input
                  value={formData.name_zh}
                  onChange={(e) => setFormData({ ...formData, name_zh: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Quy Cách / Tiêu chuẩn (规格型号)
                </label>
                <input
                  value={formData.specification}
                  onChange={(e) => setFormData({ ...formData, specification: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Giá Vốn (VNĐ)
                </label>
                <input
                  type="number"
                  value={formData.cost_price}
                  onChange={(e) => setFormData({ ...formData, cost_price: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  Giá Bán B2B (VNĐ)
                </label>
                <input
                  type="number"
                  value={formData.sell_price}
                  onChange={(e) => setFormData({ ...formData, sell_price: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px', color: '#334155' }}>
                  {selectedGroupPrefix === 'OP' ? 'Số Lượng Đặt Hàng (Theo đơn)' : 'Tồn Kho'}
                </label>
                <input
                  type="number"
                  value={formData.stock_quantity}
                  onChange={(e) => setFormData({ ...formData, stock_quantity: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px' }}
                />
              </div>
            </div>

            <div style={{ backgroundColor: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                  Quản lý hình ảnh Cloudflare R2 ({formData.images.length}/8 ảnh)
                </span>
                {formData.images.length < 8 && (
                  <label
                    style={{
                      backgroundColor: '#0d56a6',
                      color: '#ffffff',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {uploadingImage ? '⏳ Đang tải lên R2...' : '+ Tải thêm ảnh R2'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleImageUpload}
                      style={{ display: 'none' }}
                      disabled={uploadingImage}
                    />
                  </label>
                )}
              </div>

              {formData.images.length < 8 && (
                <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                  <input
                    type="text"
                    placeholder="Dán link ảnh R2 (https://erp-cdn.sayda.vn/products/...)"
                    value={manualImageUrl}
                    onChange={(e) => setManualImageUrl(e.target.value)}
                    style={{ flex: 1, padding: '7px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff' }}
                  />
                  <button
                    type="button"
                    onClick={handleAddManualUrl}
                    style={{ padding: '7px 12px', fontSize: '12px', fontWeight: 600, backgroundColor: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                  >
                    Thêm link
                  </button>
                </div>
              )}

              {formData.images.length === 0 ? (
                <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '12px 0' }}>
                  Chưa có ảnh nào. Hãy tải ảnh lên R2 hoặc dán link (tối đa 8 ảnh).
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                  {formData.images.map((url, idx) => (
                    <div
                      key={idx}
                      onClick={() => setSelectedImageIndex(idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        backgroundColor: '#ffffff',
                        padding: '8px',
                        borderRadius: '6px',
                        border: idx === 0 ? '1.5px solid #0d56a6' : '1px solid #e2e8f0',
                      }}
                    >
                      <img
                        src={url}
                        alt={`Ảnh ${idx + 1}`}
                        style={{ width: '42px', height: '42px', objectFit: 'contain', backgroundColor: '#ffffff', borderRadius: '4px', border: '1px solid #e2e8f0', flexShrink: 0 }}
                      />

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 700, color: idx === 0 ? '#0d56a6' : '#64748b' }}>
                            {idx === 0 ? '★ Ảnh đại diện chính' : `Ảnh phụ #${idx + 1}`}
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSetMainImage(idx);
                              }}
                              style={{ fontSize: '11px', color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                            >
                              Đặt làm ảnh chính
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          readOnly
                          value={url}
                          onClick={(e) => {
                            e.stopPropagation();
                            (e.target as HTMLInputElement).select();
                          }}
                          style={{ width: '100%', fontSize: '11px', color: '#334155', backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '4px', padding: '4px 8px', fontFamily: 'monospace' }}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigator.clipboard?.writeText(url);
                          alert('Đã copy link ảnh R2!');
                        }}
                        style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '4px', cursor: 'pointer', flexShrink: 0 }}
                      >
                        Copy
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveImage(idx);
                        }}
                        style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', flexShrink: 0 }}
                      >
                        Xoá
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
        ) : (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                  <span style={{ padding: '4px 10px', backgroundColor: '#eff6ff', color: '#1d4ed8', borderRadius: '4px', fontSize: '12px', fontWeight: 700 }}>
                    SKU: {product.sku}
                  </span>
                  <span style={{ padding: '4px 12px', backgroundColor: '#eef2ff', color: '#4338ca', borderRadius: '999px', fontSize: '12px', fontWeight: 600 }}>
                    📂 {detectedGroup ? `[${detectedGroup.prefix === 'OP' ? 'Tự chọn' : detectedGroup.prefix}] ${detectedGroup.label}` : product.category || 'Chưa phân loại'}
                  </span>
                  <span style={{ padding: '4px 12px', backgroundColor: '#fef3c7', color: '#92400e', borderRadius: '999px', fontSize: '12px', fontWeight: 600, border: '1px solid #fde68a' }}>
                    🏭 NCC: {product.supplier_name || 'Chưa cập nhật NCC'}
                  </span>
                </div>
                <h1 style={{ fontSize: '26px', margin: '0 0 6px 0', color: '#0f172a' }}>{product.name}</h1>
                {product.name_zh && (
                  <h2 style={{ fontSize: '17px', margin: 0, color: '#0d56a6', fontWeight: 500 }}>{product.name_zh}</h2>
                )}
              </div>

              <div style={{ padding: '10px 18px', backgroundColor: stockQty > 10 ? '#dcfce7' : '#fee2e2', color: stockQty > 10 ? '#15803d' : '#dc2626', borderRadius: '8px', textAlign: 'center', flexShrink: 0 }}>
                <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px' }}>
                  {detectedGroup?.prefix === 'OP' ? 'ĐẶT THEO ĐƠN' : 'TỒN KHO'}
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800 }}>
                  {stockQty} <span style={{ fontSize: '13px', fontWeight: 600 }}>{product.unit || 'Cái'}</span>
                </div>
              </div>
            </div>

            <div style={{ borderBottom: '1px solid #e2e8f0', margin: '20px 0' }}></div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px', marginBottom: '24px' }}>
              <div style={{ backgroundColor: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>Giá Vốn (成本价)</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#334155' }}>
                  {costPrice.toLocaleString('vi-VN')} ₫
                </div>
              </div>
              <div style={{ backgroundColor: '#f0fdf4', padding: '14px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                <div style={{ fontSize: '12px', color: '#166534', marginBottom: '4px' }}>Giá Bán B2B (销售价)</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#15803d' }}>
                  {sellPrice.toLocaleString('vi-VN')} ₫
                </div>
              </div>
              <div style={{ backgroundColor: '#eff6ff', padding: '14px', borderRadius: '8px', border: '1px solid #bfdbfe' }}>
                <div style={{ fontSize: '12px', color: '#1e40af', marginBottom: '4px' }}>Biên Lợi Nhuận</div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: '#1d4ed8' }}>
                  {margin}%
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px', backgroundColor: '#f8fafc', padding: '16px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#64748b' }}>Nhóm ngành / Danh mục (Category):</p>
                <p style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#4338ca' }}>
                  {detectedGroup ? `[${detectedGroup.prefix === 'OP' ? 'Tự chọn' : detectedGroup.prefix}] ${detectedGroup.label}` : product.category || 'Chưa phân loại'}
                </p>
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#64748b' }}>Nhà cung cấp nguồn (Supplier):</p>
                <p style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#92400e' }}>
                  {product.supplier_name || 'Chưa cập nhật nhà cung cấp'}
                </p>
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#64748b' }}>Đơn vị tính (ĐVT):</p>
                <p style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
                  {product.unit || 'Cái'}
                </p>
              </div>
              <div>
                <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#64748b' }}>Quy cách / Tiêu chuẩn (规格型号):</p>
                <p style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
                  {product.specification || 'Theo tiêu chuẩn NSX'}
                </p>
              </div>
            </div>

            <div style={{ backgroundColor: '#f8fafc', padding: '18px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
              <h3 style={{ margin: '0 0 8px 0', fontSize: '14px', color: '#334155' }}>Quy cách & Mô tả chi tiết (详细描述)</h3>
              <p style={{ margin: 0, fontSize: '14px', color: '#475569', lineHeight: '1.6', whiteSpace: 'pre-line' }}>
                {product.specification || 'Chưa có mô tả chi tiết cho sản phẩm này.'}
              </p>
            </div>
          </div>
        )}
      </div>

      <div style={{ marginTop: '24px', backgroundColor: '#ffffff', padding: '24px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        <h3 style={{ margin: '0 0 16px 0', fontSize: '16px', color: '#0f172a' }}>
          Lịch sử Xuất / Nhập Kho gần đây
        </h3>
        {transactions.length === 0 ? (
          <p style={{ margin: 0, fontSize: '14px', color: '#94a3b8' }}>Chưa có giao dịch kho nào cho mã SKU này.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                <th style={{ padding: '10px' }}>Thời gian</th>
                <th style={{ padding: '10px' }}>Loại giao dịch</th>
                <th style={{ padding: '10px', textAlign: 'right' }}>Số lượng</th>
                <th style={{ padding: '10px' }}>Ghi chú / Chứng từ</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((tx: any) => (
                <tr key={tx.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px', color: '#64748b' }}>
                    {tx.created_at ? new Date(tx.created_at).toLocaleString('vi-VN') : '-'}
                  </td>
                  <td style={{ padding: '10px', fontWeight: 600 }}>{tx.type || tx.transaction_type || '-'}</td>
                  <td style={{ padding: '10px', textAlign: 'right', fontWeight: 700 }}>{tx.quantity}</td>
                  <td style={{ padding: '10px', color: '#475569' }}>{tx.note || tx.reference_code || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isLightboxOpen && activeImage && (
        <div
          onClick={() => {
            setIsLightboxOpen(false);
            setIsZoomed(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: '16px',
              left: '24px',
              right: '24px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              color: '#ffffff',
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 600 }}>
              {product.sku} — {product.name} ({selectedImageIndex + 1}/{images.length})
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setIsZoomed((z) => !z)}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  border: '1px solid rgba(255,255,255,0.3)',
                  backgroundColor: 'rgba(255,255,255,0.12)',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isZoomed ? 'Thu nhỏ (100%)' : '🔍 Phóng to (200%)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLightboxOpen(false);
                  setIsZoomed(false);
                }}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#ef4444',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ✕ Đóng (ESC)
              </button>
            </div>
          </div>

          {images.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePrevImage();
              }}
              style={{
                position: 'absolute',
                left: '20px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.18)',
                color: '#ffffff',
                fontSize: '20px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ‹
            </button>
          )}

          <div
            onClick={(e) => {
              e.stopPropagation();
              setIsZoomed((z) => !z);
            }}
            style={{
              maxWidth: '88vw',
              maxHeight: '78vh',
              backgroundColor: '#ffffff',
              borderRadius: '10px',
              padding: '16px',
              overflow: isZoomed ? 'auto' : 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: isZoomed ? 'zoom-out' : 'zoom-in',
            }}
          >
            <img
              src={activeImage}
              alt={product.name}
              style={{
                maxWidth: isZoomed ? 'none' : '82vw',
                maxHeight: isZoomed ? 'none' : '72vh',
                width: isZoomed ? '1400px' : 'auto',
                objectFit: 'contain',
                backgroundColor: '#ffffff',
                transition: 'all 0.2s ease',
              }}
            />
          </div>

          {images.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleNextImage();
              }}
              style={{
                position: 'absolute',
                right: '20px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.18)',
                color: '#ffffff',
                fontSize: '20px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ›
            </button>
          )}
        </div>
      )}
    </div>
  );
}
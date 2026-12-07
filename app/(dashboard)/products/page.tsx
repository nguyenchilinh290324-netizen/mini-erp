'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';

interface Product {
  id?: number;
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

const initialForm: Product = {
  sku: '',
  name: '',
  name_zh: '',
  specification: '',
  category: '',
  supplier_name: '',
  unit: 'Cái',
  cost_price: 0,
  sell_price: 0,
  stock_quantity: 0,
  image_url: '',
  images: [],
};

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [showSupplierCol, setShowSupplierCol] = useState(false); // Mặc định ẩn cột NCC ở danh mục lớn
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState<Product>(initialForm);
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [newlyUploadedUrls, setNewlyUploadedUrls] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/products');
      const data = await res.json();
      if (Array.isArray(data)) {
        setProducts(
          data.map((p: any) => ({
            ...p,
            supplier_name: p.supplier_name || '',
            images:
              Array.isArray(p.images) && p.images.length > 0
                ? p.images
                : p.image_url
                ? [p.image_url]
                : [],
          }))
        );
      }
    } catch (err) {
      console.error('Lỗi tải sản phẩm:', err);
    } finally {
      setLoading(false);
    }
  };

  // Tải thêm danh sách NCC từ module /api/suppliers (nếu có) để gợi ý khi nhập
  const fetchSuppliers = async () => {
    try {
      const res = await fetch('/api/suppliers');
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.suppliers || [];
      const names = list
        .map((s: any) => String(s.name || s.company_name || '').trim())
        .filter(Boolean);
      setSupplierOptions(Array.from(new Set(names)));
    } catch {
      // Bỏ qua nếu chưa có dữ liệu suppliers
    }
  };

  useEffect(() => {
    fetchProducts();
    fetchSuppliers();
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category && p.category.trim() !== '') {
        set.add(p.category.trim());
      }
    });
    return Array.from(set).sort();
  }, [products]);

  const allSupplierSuggestions = useMemo(() => {
    const set = new Set<string>(supplierOptions);
    products.forEach((p) => {
      if (p.supplier_name && p.supplier_name.trim() !== '') {
        set.add(p.supplier_name.trim());
      }
    });
    return Array.from(set).sort();
  }, [products, supplierOptions]);

  const handleOpenEdit = (p: Product) => {
    const existingImages =
      Array.isArray(p.images) && p.images.length > 0
        ? p.images
        : p.image_url
        ? [p.image_url]
        : [];
    setFormData({
      ...p,
      supplier_name: p.supplier_name || '',
      images: existingImages.slice(0, 8),
      image_url: existingImages[0] || p.image_url || '',
    });
    setManualImageUrl('');
    setNewlyUploadedUrls([]);
    setIsModalOpen(true);
  };

  const handleCloseModal = async () => {
    if (newlyUploadedUrls.length > 0) {
      await Promise.all(
        newlyUploadedUrls.map((url) =>
          fetch(`/api/upload?url=${encodeURIComponent(url)}`, { method: 'DELETE' }).catch(() => {})
        )
      );
    }
    setNewlyUploadedUrls([]);
    setIsModalOpen(false);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    const url = manualImageUrl.trim();
    if (!url) return;
    if (formData.images.length >= 8) {
      alert('Đã đạt tối đa 8 ảnh!');
      return;
    }
    setFormData((prev) => {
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
    const targetUrl = formData.images[index];
    if (targetUrl && newlyUploadedUrls.includes(targetUrl)) {
      await fetch(`/api/upload?url=${encodeURIComponent(targetUrl)}`, { method: 'DELETE' }).catch(() => {});
      setNewlyUploadedUrls((prev) => prev.filter((u) => u !== targetUrl));
    }

    setFormData((prev) => {
      const nextImages = prev.images.filter((_, i) => i !== index);
      return {
        ...prev,
        images: nextImages,
        image_url: nextImages[0] || '',
      };
    });
  };

  const handleSetMainImage = (index: number) => {
    if (index === 0) return;
    setFormData((prev) => {
      const selected = prev.images[index];
      const nextImages = [selected, ...prev.images.filter((_, i) => i !== index)];
      return {
        ...prev,
        images: nextImages,
        image_url: nextImages[0] || '',
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...formData,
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
        setIsModalOpen(false);
        setFormData(initialForm);
        fetchProducts();
      } else {
        const err = await res.json();
        alert(err.error || 'Lỗi khi lưu sản phẩm');
      }
    } catch {
      alert('Lỗi kết nối máy chủ');
    }
  };

  const handleDelete = async (id?: number) => {
    if (!id || !confirm('Bạn có chắc chắn muốn xoá sản phẩm này?')) return;
    await fetch(`/api/products?id=${id}`, { method: 'DELETE' });
    fetchProducts();
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(true);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

      const mappedItems = rows
        .map((row) => ({
          sku: row['Mã SKU (SKU)'] || row['SKU'] || row['Mã SKU'] || '',
          name: row['Tên Hàng Hoá (Name)'] || row['Name'] || row['Tên Hàng Hoá'] || '',
          name_zh: row['Tên Tiếng Trung (中文名称)'] || row['NameZH'] || row['Tên Tiếng Trung'] || '',
          specification: row['Quy Cách (规格型号)'] || row['Specification'] || row['Quy Cách'] || '',
          category: row['Danh Mục (Category)'] || row['Category'] || row['Danh Mục'] || '',
          supplier_name: row['Nhà Cung Cấp (Supplier)'] || row['Supplier'] || row['Nhà Cung Cấp'] || '',
          unit: row['ĐVT (单位)'] || row['Unit'] || row['ĐVT'] || 'Cái',
          cost_price: Number(String(row['Giá Vốn (成本价)'] || row['CostPrice'] || row['Giá Vốn'] || 0).replace(/,/g, '')),
          sell_price: Number(String(row['Giá Bán (销售价)'] || row['SellPrice'] || row['Giá Bán'] || 0).replace(/,/g, '')),
          stock_quantity: Number(String(row['Tồn Kho (库存)'] || row['Stock'] || row['Tồn Kho'] || 0).replace(/,/g, '')),
          image_url: row['Link Ảnh R2 (图片链接 - Tuỳ chọn)'] || row['ImageURL'] || '',
        }))
        .filter((item) => item.sku && item.name);

      if (mappedItems.length === 0) {
        alert('Không tìm thấy dòng dữ liệu hợp lệ! Vui lòng giữ nguyên dòng tiêu đề cột của file Excel mẫu.');
        setImportingExcel(false);
        return;
      }

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: mappedItems }),
      });

      if (res.ok) {
        alert(`Đã nhập thành công ${mappedItems.length} sản phẩm lên Neon DB!`);
        fetchProducts();
      } else {
        const err = await res.json();
        alert('Lỗi khi nhập Excel: ' + (err.error || ''));
      }
    } catch {
      alert('File Excel không hợp lệ!');
    } finally {
      setImportingExcel(false);
      e.target.value = '';
    }
  };

  const handleExportExcel = () => {
    const exportRows = products.map((p) => ({
      'Mã SKU (SKU)': p.sku,
      'Tên Hàng Hoá (Name)': p.name,
      'Tên Tiếng Trung (中文名称)': p.name_zh || '',
      'Quy Cách (规格型号)': p.specification || '',
      'Danh Mục (Category)': p.category || '',
      'Nhà Cung Cấp (Supplier)': p.supplier_name || '',
      'ĐVT (单位)': p.unit || 'Cái',
      'Giá Vốn (成本价)': Number(p.cost_price || 0),
      'Giá Bán (销售价)': Number(p.sell_price || 0),
      'Tồn Kho (库存)': Number(p.stock_quantity || 0),
      'Link Ảnh R2 (图片链接 - Tuỳ chọn)': (p.images && p.images.length > 0 ? p.images.join(', ') : p.image_url) || '',
    }));
    const ws = XLSX.utils.json_to_sheet(exportRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Danh_Muc_San_Pham');
    XLSX.writeFile(wb, 'KMD_ERP_Danh_Muc_San_Pham.xlsx');
  };

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      p.sku?.toLowerCase().includes(search.toLowerCase()) ||
      p.name?.toLowerCase().includes(search.toLowerCase()) ||
      p.name_zh?.toLowerCase().includes(search.toLowerCase()) ||
      p.specification?.toLowerCase().includes(search.toLowerCase()) ||
      p.category?.toLowerCase().includes(search.toLowerCase()) ||
      p.supplier_name?.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      selectedCategory === 'ALL' ||
      (selectedCategory === 'UNCATEGORIZED' && (!p.category || p.category.trim() === '')) ||
      p.category?.trim() === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  const colSpanCount = showSupplierCol ? 11 : 10;

  return (
    <div style={{ maxWidth: '1480px', margin: '0 auto', padding: '24px', fontFamily: 'Segoe UI, Arial, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#111827', margin: 0 }}>
          Quản lý Danh mục Hàng hoá
        </h1>
        <span style={{ fontSize: '13px', color: '#64748b' }}>
          Hiển thị <strong>{filteredProducts.length}</strong> / {products.length} mã hàng
        </span>
      </div>

      <div style={{ backgroundColor: '#ffffff', borderRadius: '10px', padding: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.08)' }}>
        {/* THANH CÔNG CỤ */}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button
              onClick={() => {
                setFormData(initialForm);
                setManualImageUrl('');
                setNewlyUploadedUrls([]);
                setIsModalOpen(true);
              }}
              style={{ backgroundColor: '#10b981', color: '#ffffff', border: 'none', padding: '10px 16px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px' }}
            >
              + Thêm Sản Phẩm Mới
            </button>

            <label
              style={{ backgroundColor: '#0d56a6', color: '#ffffff', padding: '10px 16px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px', display: 'inline-block' }}
            >
              {importingExcel ? '⏳ Đang tải lên Neon...' : '📥 Nhập từ File Excel'}
              <input type="file" accept=".xlsx,.xls" onChange={handleExcelImport} style={{ display: 'none' }} disabled={importingExcel} />
            </label>

            <button
              onClick={handleExportExcel}
              style={{ backgroundColor: '#f8fafc', color: '#334155', border: '1px solid #cbd5e1', padding: '10px 16px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', fontSize: '14px' }}
            >
              📤 Xuất File Excel Mẫu
            </button>

            {/* Nút bật/tắt hiển thị cột Nhà cung cấp ở bảng danh mục lớn */}
            <button
              type="button"
              onClick={() => setShowSupplierCol((prev) => !prev)}
              style={{
                backgroundColor: showSupplierCol ? '#fef3c7' : '#f8fafc',
                color: showSupplierCol ? '#92400e' : '#475569',
                border: showSupplierCol ? '1px solid #f59e0b' : '1px solid #cbd5e1',
                padding: '10px 14px',
                borderRadius: '6px',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '13px',
              }}
              title="Ẩn/hiện cột Nhà cung cấp trên bảng danh mục tổng"
            >
              {showSupplierCol ? '🙈 Ẩn cột NCC' : '👁️ Hiện cột NCC'}
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              style={{ padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px', backgroundColor: '#ffffff', color: '#1e293b', minWidth: '190px', cursor: 'pointer' }}
            >
              <option value="ALL">📂 Tất cả danh mục ({products.length})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              <option value="UNCATEGORIZED">Chưa phân loại</option>
            </select>

            <input
              type="text"
              placeholder="Tìm SKU, Tên, Quy cách, NCC..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '280px', padding: '9px 14px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px', outline: 'none' }}
            />
          </div>
        </div>

        {/* BẢNG DANH SÁCH SẢN PHẨM */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left' }}>
                <th style={{ padding: '12px' }}>SKU</th>
                <th style={{ padding: '12px' }}>Tên Hàng Hoá</th>
                <th style={{ padding: '12px' }}>Danh Mục</th>
                {showSupplierCol && <th style={{ padding: '12px' }}>Nhà Cung Cấp</th>}
                <th style={{ padding: '12px' }}>Tên Tiếng Trung</th>
                <th style={{ padding: '12px' }}>Quy Cách</th>
                <th style={{ padding: '12px' }}>ĐVT</th>
                <th style={{ padding: '12px', textAlign: 'right' }}>Giá Vốn</th>
                <th style={{ padding: '12px', textAlign: 'right' }}>Giá Bán</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Tồn Kho</th>
                <th style={{ padding: '12px', textAlign: 'center' }}>Hành Động</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={colSpanCount} style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>Đang tải dữ liệu...</td>
                </tr>
              ) : filteredProducts.length > 0 ? (
                filteredProducts.map((p) => {
                  const thumbUrl = p.images?.[0] || p.image_url;
                  const imgCount = p.images?.length || (p.image_url ? 1 : 0);
                  return (
                    <tr key={p.id || p.sku} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px', fontWeight: 700, color: '#0f172a' }}>{p.sku}</td>

                      <td style={{ padding: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          {thumbUrl ? (
                            <Link href={p.id ? `/products/${p.id}/detail` : '#'} style={{ position: 'relative', display: 'inline-block', flexShrink: 0 }}>
                              <img
                                src={thumbUrl}
                                alt={p.name}
                                style={{ width: '42px', height: '42px', objectFit: 'contain', backgroundColor: '#ffffff', borderRadius: '4px', border: '1px solid #e2e8f0' }}
                              />
                              {imgCount > 1 && (
                                <span style={{ position: 'absolute', bottom: '-4px', right: '-4px', backgroundColor: '#0d56a6', color: '#fff', fontSize: '10px', fontWeight: 700, padding: '1px 4px', borderRadius: '4px' }}>
                                  +{imgCount - 1}
                                </span>
                              )}
                            </Link>
                          ) : null}
                          {p.id ? (
                            <Link
                              href={`/products/${p.id}/detail`}
                              style={{ fontWeight: 600, color: '#0d56a6', textDecoration: 'none' }}
                              title="Xem chi tiết sản phẩm & nhà cung cấp"
                            >
                              {p.name}
                            </Link>
                          ) : (
                            <span style={{ fontWeight: 500, color: '#1e293b' }}>{p.name}</span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '12px' }}>
                        {p.category ? (
                          <span
                            onClick={() => setSelectedCategory(p.category.trim())}
                            title="Lọc theo danh mục này"
                            style={{
                              display: 'inline-block',
                              padding: '3px 10px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 600,
                              backgroundColor: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #dbeafe',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {p.category}
                          </span>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#94a3b8' }}>Chưa phân loại</span>
                        )}
                      </td>

                      {showSupplierCol && (
                        <td style={{ padding: '12px', color: '#92400e', fontWeight: 500 }}>
                          {p.supplier_name || <span style={{ color: '#94a3b8', fontWeight: 400 }}>-</span>}
                        </td>
                      )}

                      <td style={{ padding: '12px', color: '#0d56a6', fontWeight: 500 }}>{p.name_zh || '-'}</td>
                      <td style={{ padding: '12px', color: '#475569' }}>{p.specification || '-'}</td>
                      <td style={{ padding: '12px', color: '#64748b' }}>{p.unit || 'Cái'}</td>
                      <td style={{ padding: '12px', textAlign: 'right', color: '#475569' }}>{Number(p.cost_price).toLocaleString('vi-VN')}</td>
                      <td style={{ padding: '12px', textAlign: 'right', fontWeight: 700, color: '#15803d' }}>{Number(p.sell_price).toLocaleString('vi-VN')}</td>
                      <td style={{ padding: '12px', textAlign: 'center', fontWeight: 600 }}>{p.stock_quantity}</td>
                      <td style={{ padding: '12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {p.id && (
                          <Link
                            href={`/products/${p.id}/detail`}
                            style={{ color: '#059669', fontWeight: 600, textDecoration: 'none', marginRight: '10px' }}
                          >
                            Chi tiết
                          </Link>
                        )}
                        <button
                          onClick={() => handleOpenEdit(p)}
                          style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 600, cursor: 'pointer', marginRight: '10px' }}
                        >
                          Sửa
                        </button>
                        <button
                          onClick={() => handleDelete(p.id)}
                          style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 600, cursor: 'pointer' }}
                        >
                          Xoá
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={colSpanCount} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>Không tìm thấy sản phẩm nào.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL THÊM / SỬA SẢN PHẨM */}
      {isModalOpen && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ backgroundColor: '#ffffff', width: '100%', maxWidth: '720px', borderRadius: '10px', padding: '24px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)', maxHeight: '92vh', overflowY: 'auto' }}>
            <h2 style={{ marginTop: 0, marginBottom: '20px', fontSize: '18px', fontWeight: 700 }}>
              {formData.id ? 'Chỉnh sửa Sản phẩm' : 'Thêm Sản phẩm Mới'}
            </h2>

            <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Mã SKU *</label>
                <input required value={formData.sku} onChange={(e) => setFormData({ ...formData, sku: e.target.value })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Đơn vị tính (ĐVT)</label>
                <input value={formData.unit} onChange={(e) => setFormData({ ...formData, unit: e.target.value })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tên Hàng Hoá (Tiếng Việt) *</label>
                <input required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tên Tiếng Trung (中文名称)</label>
                <input value={formData.name_zh} onChange={(e) => setFormData({ ...formData, name_zh: e.target.value })} placeholder="VD: 无铅焊锡丝" style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Quy Cách (规格型号)</label>
                <input value={formData.specification} onChange={(e) => setFormData({ ...formData, specification: e.target.value })} placeholder="VD: 0.8mm - Cuộn 500g" style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Danh Mục (Phân loại)</label>
                <input
                  list="category-suggestions"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  placeholder="Chọn hoặc nhập phân loại..."
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
                <datalist id="category-suggestions">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Nhà Cung Cấp (Supplier)</label>
                <input
                  list="supplier-suggestions"
                  value={formData.supplier_name}
                  onChange={(e) => setFormData({ ...formData, supplier_name: e.target.value })}
                  placeholder="Chọn hoặc nhập tên nhà cung cấp..."
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }}
                />
                <datalist id="supplier-suggestions">
                  {allSupplierSuggestions.map((sup) => (
                    <option key={sup} value={sup} />
                  ))}
                </datalist>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Giá Vốn (VNĐ)</label>
                <input type="number" value={formData.cost_price} onChange={(e) => setFormData({ ...formData, cost_price: Number(e.target.value) })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Giá Bán (VNĐ)</label>
                <input type="number" value={formData.sell_price} onChange={(e) => setFormData({ ...formData, sell_price: Number(e.target.value) })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tồn Kho</label>
                <input type="number" value={formData.stock_quantity} onChange={(e) => setFormData({ ...formData, stock_quantity: Number(e.target.value) })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              {/* KHU VỰC QUẢN LÝ ẢNH & LINK R2 (TỐI ĐA 8 ẢNH) */}
              <div style={{ gridColumn: 'span 2', backgroundColor: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                    Hình ảnh sản phẩm trên Cloudflare R2 ({formData.images.length}/8 ảnh)
                  </label>
                  {formData.images.length < 8 && (
                    <label style={{ backgroundColor: '#0d56a6', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                      {uploadingImage ? '⏳ Đang tải lên R2...' : '+ Tải ảnh lên R2'}
                      <input type="file" accept="image/*" multiple onChange={handleImageUpload} style={{ display: 'none' }} disabled={uploadingImage} />
                    </label>
                  )}
                </div>

                {formData.images.length < 8 && (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                    <input
                      type="text"
                      placeholder="Hoặc dán trực tiếp link ảnh R2 (https://erp-cdn.sayda.vn/...)"
                      value={manualImageUrl}
                      onChange={(e) => setManualImageUrl(e.target.value)}
                      style={{ flex: 1, padding: '7px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#fff' }}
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
                    Chưa có ảnh nào. Hãy tải ảnh lên R2 hoặc dán link ảnh (tối đa 8 ảnh).
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {formData.images.map((url, idx) => (
                      <div
                        key={idx}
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
                          style={{ width: '44px', height: '44px', objectFit: 'contain', backgroundColor: '#ffffff', borderRadius: '4px', border: '1px solid #e2e8f0', flexShrink: 0 }}
                        />

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: idx === 0 ? '#0d56a6' : '#64748b' }}>
                              {idx === 0 ? '★ Ảnh đại diện chính' : `Ảnh phụ #${idx + 1}`}
                            </span>
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => handleSetMainImage(idx)}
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
                            onClick={(e) => (e.target as HTMLInputElement).select()}
                            style={{ width: '100%', fontSize: '12px', color: '#334155', backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '4px', padding: '4px 8px', fontFamily: 'monospace' }}
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(url);
                            alert('Đã copy link ảnh R2!');
                          }}
                          style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '4px', cursor: 'pointer', flexShrink: 0 }}
                          title="Copy link R2"
                        >
                          Copy
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          style={{ padding: '5px 8px', fontSize: '11px', fontWeight: 600, backgroundColor: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', flexShrink: 0 }}
                          title="Xoá ảnh này"
                        >
                          Xoá
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ gridColumn: 'span 2', display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '12px' }}>
                <button type="button" onClick={handleCloseModal} style={{ padding: '9px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', cursor: 'pointer' }}>
                  Huỷ
                </button>
                <button type="submit" style={{ padding: '9px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#0d56a6', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}>
                  Lưu Sản Phẩm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
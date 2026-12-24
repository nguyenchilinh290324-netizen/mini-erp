'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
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

interface IndustryGroup {
  code: string;
  name: string;
  prefix: 'EL' | 'TS' | 'AT' | 'AW' | 'MO' | 'PW' | 'TT' | 'EC' | 'IC' | 'OP';
  label: string;
  defaultUnit: string;
}

const TARGET_IMAGE_SIZE = 510;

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

/**
 * Chuẩn hoá bất kỳ ảnh nào về kích thước cố định 510x510px PNG,
 * căn giữa trên nền trắng (giữ nguyên tỉ lệ gốc, không méo ảnh).
 */
async function resizeImageToSquarePng(file: File, targetSize = TARGET_IMAGE_SIZE): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Không thể đọc file ảnh ${file.name}`));
      image.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh (canvas)');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);

    const scale = Math.min(targetSize / img.width, targetSize / img.height);
    const drawW = Math.round(img.width * scale);
    const drawH = Math.round(img.height * scale);
    const dx = Math.round((targetSize - drawW) / 2);
    const dy = Math.round((targetSize - drawH) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawW, drawH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Không thể xuất ảnh PNG'))),
        'image/png'
      );
    });

    const baseName = (file.name || 'product')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 40) || 'product';

    return new File([blob], `${baseName}-${targetSize}x${targetSize}.png`, {
      type: 'image/png',
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function detectGroup(p: Partial<Product>): IndustryGroup | undefined {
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
  if (p === 'OP') return clean.length > 0;
  return clean.startsWith(`${p}-`) || clean.startsWith(`JMT-${p}-`);
}

function generateNextSku(prefix: string, allProducts: Product[]): string {
  const p = (prefix || 'OP').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OP';
  const regex = new RegExp(`^(?:JMT-)?${p}-(?:[A-Z0-9]+-)?(\\d+)$`, 'i');
  let maxNum = 0;

  for (const item of allProducts) {
    const match = (item.sku || '').trim().match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `${p}-${String(maxNum + 1).padStart(4, '0')}`;
}

const initialForm: Product = {
  sku: 'EL-0001',
  name: '',
  name_zh: '',
  specification: '',
  category: INDUSTRY_GROUPS[0].label,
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
  const [selectedPrefix, setSelectedPrefix] = useState<string>('ALL');
  const [showSupplierCol, setShowSupplierCol] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState<Product>(initialForm);
  const [selectedFormPrefix, setSelectedFormPrefix] = useState<string>('EL');
  const [customOpPrefix, setCustomOpPrefix] = useState<string>('OP');
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [newlyUploadedUrls, setNewlyUploadedUrls] = useState<string[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [dragOverImage, setDragOverImage] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);

  const imageCountRef = useRef(0);
  const uploadingRef = useRef(false);
  imageCountRef.current = formData.images.length;
  uploadingRef.current = uploadingImage;

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/products', { cache: 'no-store' });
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

  const fetchSuppliers = async () => {
    try {
      const res = await fetch('/api/suppliers', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.suppliers || [];
      const names: string[] = list
        .map((s: any) => String(s.name || s.company_name || '').trim())
        .filter((n: string): n is string => Boolean(n));
      setSupplierOptions(Array.from(new Set(names)));
    } catch {
      // Bỏ qua nếu chưa có dữ liệu suppliers
    }
  };

  useEffect(() => {
    fetchProducts();
    fetchSuppliers();
  }, []);

  // Hàm dùng chung cho Ctrl+V, kéo thả và nút chọn file:
  // tự chỉnh ảnh về 510x510px nền trắng rồi đẩy thẳng lên Cloudflare R2
  const processAndUploadFiles = useCallback(async (rawFiles: File[]) => {
    const imageFiles = rawFiles.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    if (uploadingRef.current) return;

    const remainingSlots = 8 - imageCountRef.current;
    if (remainingSlots <= 0) {
      alert('Đã đạt tối đa 8 ảnh cho sản phẩm này!');
      return;
    }

    const filesToUpload = imageFiles.slice(0, remainingSlots);
    setUploadingImage(true);
    setUploadStatus(`Đang chỉnh ${TARGET_IMAGE_SIZE}×${TARGET_IMAGE_SIZE}px & tải lên R2...`);

    try {
      const uploadedUrls: string[] = [];
      for (const rawFile of filesToUpload) {
        const resizedFile = await resizeImageToSquarePng(rawFile, TARGET_IMAGE_SIZE);
        const form = new FormData();
        form.append('file', resizedFile);

        const res = await fetch('/api/upload', { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) {
          uploadedUrls.push(data.url);
        } else {
          alert(data.message || data.error || `Lỗi tải ảnh ${rawFile.name} lên R2`);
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
        setUploadStatus(
          `✓ Đã đẩy ${uploadedUrls.length} ảnh (${TARGET_IMAGE_SIZE}×${TARGET_IMAGE_SIZE}px) lên R2`
        );
      } else {
        setUploadStatus(null);
      }
    } catch (err: any) {
      console.error(err);
      setUploadStatus(null);
      alert(err?.message || 'Không thể kết nối API upload R2');
    } finally {
      setUploadingImage(false);
    }
  }, []);

  // Bắt sự kiện Ctrl+V ở bất kỳ đâu khi đang mở modal Thêm/Sửa sản phẩm
  useEffect(() => {
    if (!isModalOpen) return;

    const handleWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedImages: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) pastedImages.push(file);
        }
      }

      // Chỉ chặn mặc định khi clipboard thực sự có ảnh (dán chữ vào SKU/Tên vẫn bình thường)
      if (pastedImages.length > 0) {
        e.preventDefault();
        processAndUploadFiles(pastedImages);
      }
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [isModalOpen, processAndUploadFiles]);

  const groupCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: products.length,
      UNCATEGORIZED: 0,
    };
    INDUSTRY_GROUPS.forEach((g) => {
      counts[g.prefix] = 0;
    });

    products.forEach((p) => {
      const grp = detectGroup(p);
      if (grp) {
        counts[grp.prefix] += 1;
      } else {
        counts.UNCATEGORIZED += 1;
      }
    });
    return counts;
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

  const handleOpenAdd = () => {
    const defaultGrp =
      INDUSTRY_GROUPS.find((g) => g.prefix === selectedPrefix) || INDUSTRY_GROUPS[0];
    setSelectedFormPrefix(defaultGrp.prefix);
    setCustomOpPrefix('OP');
    setFormData({
      ...initialForm,
      sku: generateNextSku(defaultGrp.prefix, products),
      category: defaultGrp.label,
      unit: defaultGrp.defaultUnit,
    });
    setManualImageUrl('');
    setNewlyUploadedUrls([]);
    setUploadStatus(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (p: Product) => {
    const existingImages =
      Array.isArray(p.images) && p.images.length > 0
        ? p.images
        : p.image_url
        ? [p.image_url]
        : [];
    const detected = detectGroup(p) || INDUSTRY_GROUPS[0];
    setSelectedFormPrefix(detected.prefix);
    if (detected.prefix === 'OP') {
      const firstPart = (p.sku || '').split('-')[0]?.toUpperCase() || 'OP';
      setCustomOpPrefix(firstPart);
    } else {
      setCustomOpPrefix('OP');
    }
    setFormData({
      ...p,
      category: p.category || detected.label,
      supplier_name: p.supplier_name || '',
      images: existingImages.slice(0, 8),
      image_url: existingImages[0] || p.image_url || '',
    });
    setManualImageUrl('');
    setNewlyUploadedUrls([]);
    setUploadStatus(null);
    setIsModalOpen(true);
  };

  const handleFormGroupChange = (newPrefix: string) => {
    setSelectedFormPrefix(newPrefix);
    const grp = INDUSTRY_GROUPS.find((g) => g.prefix === newPrefix);
    if (!grp) return;

    const prefixToUse = grp.prefix === 'OP' ? (customOpPrefix.trim() || 'OP') : grp.prefix;
    setFormData((prev) => {
      const shouldUpdateSku = !prev.id || !isSkuValidForGroup(prev.sku, grp.prefix);
      return {
        ...prev,
        category: grp.label,
        unit: !prev.id ? grp.defaultUnit : prev.unit,
        sku: shouldUpdateSku ? generateNextSku(prefixToUse, products) : prev.sku,
      };
    });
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
    setUploadStatus(null);
    setIsModalOpen(false);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      await processAndUploadFiles(files);
    }
    e.target.value = '';
  };

  const handleImageDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverImage(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      await processAndUploadFiles(files);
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
    const activeGroup = INDUSTRY_GROUPS.find((g) => g.prefix === selectedFormPrefix) || INDUSTRY_GROUPS[0];
    const cleanSku = formData.sku.trim().toUpperCase();

    if (!isSkuValidForGroup(cleanSku, activeGroup.prefix)) {
      alert(
        `Mã SKU "${cleanSku}" chưa đúng chuẩn nhóm ${activeGroup.label}!\nMã SKU cần bắt đầu bằng "${activeGroup.prefix}-" (VD: ${activeGroup.prefix}-0001) hoặc "JMT-${activeGroup.prefix}-".`
      );
      return;
    }

    try {
      const payload = {
        ...formData,
        sku: cleanSku,
        category: activeGroup.label,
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
        setUploadStatus(null);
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
        .map((row) => {
          const sku = String(row['Mã SKU (SKU)'] || row['SKU'] || row['Mã SKU'] || '').trim().toUpperCase();
          const rawCategory = String(row['Danh Mục (Category)'] || row['Category'] || row['Danh Mục'] || '').trim();
          const matchedGrp = detectGroup({ sku, category: rawCategory });

          return {
            sku,
            name: row['Tên Hàng Hoá (Name)'] || row['Name'] || row['Tên Hàng Hoá'] || '',
            name_zh: row['Tên Tiếng Trung (中文名称)'] || row['NameZH'] || row['Tên Tiếng Trung'] || '',
            specification: row['Quy Cách (规格型号)'] || row['Specification'] || row['Quy Cách'] || '',
            category: matchedGrp ? matchedGrp.label : rawCategory,
            supplier_name: row['Nhà Cung Cấp (Supplier)'] || row['Supplier'] || row['Nhà Cung Cấp'] || '',
            unit: row['ĐVT (单位)'] || row['Unit'] || row['ĐVT'] || matchedGrp?.defaultUnit || 'Cái',
            cost_price: Number(String(row['Giá Vốn (成本价)'] || row['CostPrice'] || row['Giá Vốn'] || 0).replace(/,/g, '')),
            sell_price: Number(String(row['Giá Bán (销售价)'] || row['SellPrice'] || row['Giá Bán'] || 0).replace(/,/g, '')),
            stock_quantity: Number(String(row['Tồn Kho (库存)'] || row['Stock'] || row['Tồn Kho'] || 0).replace(/,/g, '')),
            image_url: row['Link Ảnh R2 (图片链接 - Tuỳ chọn)'] || row['ImageURL'] || '',
          };
        })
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
    const exportRows = products.map((p) => {
      const grp = detectGroup(p);
      return {
        'Mã SKU (SKU)': p.sku,
        'Tên Hàng Hoá (Name)': p.name,
        'Tên Tiếng Trung (中文名称)': p.name_zh || '',
        'Quy Cách (规格型号)': p.specification || '',
        'Danh Mục (Category)': grp ? grp.label : p.category || '',
        'Nhà Cung Cấp (Supplier)': p.supplier_name || '',
        'ĐVT (单位)': p.unit || 'Cái',
        'Giá Vốn (成本价)': Number(p.cost_price || 0),
        'Giá Bán (销售价)': Number(p.sell_price || 0),
        'Tồn Kho (库存)': Number(p.stock_quantity || 0),
        'Link Ảnh R2 (图片链接 - Tuỳ chọn)': (p.images && p.images.length > 0 ? p.images.join(', ') : p.image_url) || '',
      };
    });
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

    const grp = detectGroup(p);
    const matchesCategory =
      selectedPrefix === 'ALL' ||
      (selectedPrefix === 'UNCATEGORIZED' && !grp) ||
      grp?.prefix === selectedPrefix;

    return matchesSearch && matchesCategory;
  });

  const colSpanCount = showSupplierCol ? 11 : 10;
  const activeModalGroup = INDUSTRY_GROUPS.find((g) => g.prefix === selectedFormPrefix) || INDUSTRY_GROUPS[0];
  const isModalSkuValid = isSkuValidForGroup(formData.sku, activeModalGroup.prefix);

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
        {/* THANH CÔNG CỤ TRÊN */}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button
              onClick={handleOpenAdd}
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
              value={selectedPrefix}
              onChange={(e) => setSelectedPrefix(e.target.value)}
              style={{ padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px', backgroundColor: '#ffffff', color: '#1e293b', minWidth: '250px', cursor: 'pointer', fontWeight: 500 }}
            >
              <option value="ALL">📂 Tất cả 10 nhóm ngành ({groupCounts.ALL})</option>
              {INDUSTRY_GROUPS.map((g) => (
                <option key={g.prefix} value={g.prefix}>
                  {g.label} [{g.prefix === 'OP' ? 'Tự chọn' : g.prefix}] ({groupCounts[g.prefix] || 0})
                </option>
              ))}
              {groupCounts.UNCATEGORIZED > 0 && (
                <option value="UNCATEGORIZED">Chưa chuẩn hoá nhóm ({groupCounts.UNCATEGORIZED})</option>
              )}
            </select>

            <input
              type="text"
              placeholder="Tìm SKU (EL, TS, AT...), Tên, Quy cách, NCC..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '290px', padding: '9px 14px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '14px', outline: 'none' }}
            />
          </div>
        </div>

        {/* DẢI TABS LỌC NHANH 10 NHÓM NGÀNH */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '18px', paddingBottom: '14px', borderBottom: '1px solid #f1f5f9' }}>
          <button
            type="button"
            onClick={() => setSelectedPrefix('ALL')}
            style={{
              padding: '5px 12px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: selectedPrefix === 'ALL' ? '1px solid #0f172a' : '1px solid #cbd5e1',
              backgroundColor: selectedPrefix === 'ALL' ? '#0f172a' : '#f8fafc',
              color: selectedPrefix === 'ALL' ? '#ffffff' : '#334155',
            }}
          >
            Tất cả ({groupCounts.ALL})
          </button>

          {INDUSTRY_GROUPS.map((g) => {
            const isActive = selectedPrefix === g.prefix;
            return (
              <button
                key={g.prefix}
                type="button"
                onClick={() => setSelectedPrefix(g.prefix)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 11px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: isActive ? '1px solid #0d56a6' : '1px solid #dbeafe',
                  backgroundColor: isActive ? '#0d56a6' : '#eff6ff',
                  color: isActive ? '#ffffff' : '#1e40af',
                }}
              >
                <span
                  style={{
                    backgroundColor: isActive ? '#ffffff' : '#1d4ed8',
                    color: isActive ? '#0d56a6' : '#ffffff',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontSize: '10px',
                    fontWeight: 800,
                  }}
                >
                  {g.prefix === 'OP' ? 'TỰ CHỌN' : g.prefix}
                </span>
                <span>{g.code}. {g.name}</span>
                <span style={{ opacity: 0.85 }}>({groupCounts[g.prefix] || 0})</span>
              </button>
            );
          })}

          {groupCounts.UNCATEGORIZED > 0 && (
            <button
              type="button"
              onClick={() => setSelectedPrefix('UNCATEGORIZED')}
              style={{
                padding: '5px 11px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedPrefix === 'UNCATEGORIZED' ? '1px solid #b45309' : '1px solid #fde68a',
                backgroundColor: selectedPrefix === 'UNCATEGORIZED' ? '#b45309' : '#fffbeb',
                color: selectedPrefix === 'UNCATEGORIZED' ? '#ffffff' : '#92400e',
              }}
            >
              Chưa phân loại ({groupCounts.UNCATEGORIZED})
            </button>
          )}
        </div>

        {/* BẢNG DANH SÁCH SẢN PHẨM */}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left' }}>
                <th style={{ padding: '12px' }}>SKU</th>
                <th style={{ padding: '12px' }}>Tên Hàng Hoá</th>
                <th style={{ padding: '12px' }}>Nhóm Ngành</th>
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
                  const grp = detectGroup(p);
                  return (
                    <tr key={p.id || p.sku} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>{p.sku}</td>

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
                        {grp ? (
                          <span
                            onClick={() => setSelectedPrefix(grp.prefix)}
                            title="Bấm để lọc nhóm ngành này"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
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
                            <strong style={{ fontSize: '11px', color: '#0d56a6' }}>[{grp.prefix === 'OP' ? 'Tự chọn' : grp.prefix}]</strong>
                            <span>{grp.label}</span>
                          </span>
                        ) : p.category ? (
                          <span
                            onClick={() => setSelectedPrefix('UNCATEGORIZED')}
                            style={{
                              display: 'inline-block',
                              padding: '3px 10px',
                              borderRadius: '999px',
                              fontSize: '12px',
                              fontWeight: 600,
                              backgroundColor: '#fef3c7',
                              color: '#92400e',
                              border: '1px solid #fde68a',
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

      {/* MODAL THÊM / SỬA SẢN PHẨM CHUẨN 10 NHÓM NGÀNH */}
      {isModalOpen && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ backgroundColor: '#ffffff', width: '100%', maxWidth: '740px', borderRadius: '10px', padding: '24px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
                {formData.id ? 'Chỉnh sửa Sản phẩm' : 'Thêm Sản phẩm Mới'}
              </h2>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: '#eff6ff',
                  color: '#0d56a6',
                  border: '1px solid #bfdbfe',
                }}
              >
                {activeModalGroup.prefix === 'OP' ? 'Nhóm 10: Tự chọn tiền tố' : `SKU chuẩn nhóm: ${activeModalGroup.prefix}`}
              </span>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  Nhóm Ngành Hàng Hoá (10 nhóm chuẩn) *
                </label>
                <select
                  value={selectedFormPrefix}
                  onChange={(e) => handleFormGroupChange(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 10px',
                    border: '1.5px solid #93c5fd',
                    borderRadius: '6px',
                    backgroundColor: '#f8fafc',
                    fontWeight: 600,
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  {INDUSTRY_GROUPS.map((g) => (
                    <option key={g.prefix} value={g.prefix}>
                      {g.prefix === 'OP'
                        ? `${g.label} — Tiền tố SKU: Tự chọn`
                        : `${g.label} — Tiền tố SKU chuẩn: ${g.prefix}`}
                    </option>
                  ))}
                </select>
              </div>

              {selectedFormPrefix === 'OP' && (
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
                    style={{ width: '100%', padding: '8px 10px', border: '1px solid #93c5fd', borderRadius: '6px', fontWeight: 700, textTransform: 'uppercase' }}
                  />
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 600 }}>Mã SKU *</label>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: isModalSkuValid ? '#15803d' : '#dc2626',
                    }}
                  >
                    {activeModalGroup.prefix === 'OP'
                      ? '✓ Tự chọn tiền tố (Nhóm 10)'
                      : isModalSkuValid
                      ? `✓ Đúng tiền tố ${activeModalGroup.prefix}`
                      : `⚠ Cần tiền tố ${activeModalGroup.prefix}-`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    required
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value.toUpperCase() })}
                    placeholder={
                      activeModalGroup.prefix === 'OP'
                        ? `VD: ${customOpPrefix || 'OP'}-0001`
                        : `VD: ${activeModalGroup.prefix}-0001`
                    }
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      border: isModalSkuValid ? '1px solid #cbd5e1' : '1.5px solid #ef4444',
                      borderRadius: '6px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const prefixToUse =
                        activeModalGroup.prefix === 'OP'
                          ? (customOpPrefix.trim() || 'OP')
                          : activeModalGroup.prefix;
                      setFormData((prev) => ({
                        ...prev,
                        sku: generateNextSku(prefixToUse, products),
                      }));
                    }}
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
                    title="Tự động tạo mã SKU kế tiếp theo nhóm ngành đã chọn"
                  >
                    ⚡ Sinh SKU
                  </button>
                </div>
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
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Tên Danh Mục Lưu DB</label>
                <input
                  value={activeModalGroup.label}
                  readOnly
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: '6px', backgroundColor: '#f8fafc', color: '#475569' }}
                />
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
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>
                  {selectedFormPrefix === 'OP' ? 'Số Lượng Đặt Hàng (Theo đơn)' : 'Tồn Kho'}
                </label>
                <input type="number" value={formData.stock_quantity} onChange={(e) => setFormData({ ...formData, stock_quantity: Number(e.target.value) })} style={{ width: '100%', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
              </div>

              {/* KHU VỰC COPY-PASTE (CTRL+V) & QUẢN LÝ ẢNH R2 (TỰ CHỈNH 510×510px) */}
              <div style={{ gridColumn: 'span 2', backgroundColor: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                    Hình ảnh sản phẩm trên Cloudflare R2 ({formData.images.length}/8 ảnh — tự chuẩn hoá {TARGET_IMAGE_SIZE}×{TARGET_IMAGE_SIZE}px)
                  </label>
                  {formData.images.length < 8 && (
                    <label style={{ backgroundColor: '#0d56a6', color: '#fff', padding: '5px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: uploadingImage ? 'not-allowed' : 'pointer', opacity: uploadingImage ? 0.7 : 1 }}>
                      {uploadingImage ? '⏳ Đang xử lý & tải lên...' : '+ Tải ảnh lên R2'}
                      <input type="file" accept="image/*" multiple onChange={handleImageUpload} style={{ display: 'none' }} disabled={uploadingImage} />
                    </label>
                  )}
                </div>

                {/* VÙNG DÁN CTRL+V / KÉO THẢ */}
                {formData.images.length < 8 && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverImage(true);
                    }}
                    onDragLeave={() => setDragOverImage(false)}
                    onDrop={handleImageDrop}
                    style={{
                      padding: '14px',
                      marginBottom: '12px',
                      borderRadius: '8px',
                      border: dragOverImage ? '2px dashed #0d56a6' : '2px dashed #93c5fd',
                      backgroundColor: dragOverImage ? '#dbeafe' : '#eff6ff',
                      textAlign: 'center',
                      color: '#1e3a8a',
                      fontSize: '13px',
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: '2px' }}>
                      📋 Nhấn <kbd style={{ background: '#ffffff', border: '1px solid #93c5fd', padding: '1px 6px', borderRadius: '4px', fontSize: '12px' }}>Ctrl + V</kbd> để dán ảnh sản phẩm (hoặc kéo thả vào đây)
                    </div>
                    <div style={{ fontSize: '12px', color: '#475569' }}>
                      Ảnh tự động căn giữa nền trắng <strong>{TARGET_IMAGE_SIZE}×{TARGET_IMAGE_SIZE}px</strong> và đẩy thẳng lên Cloudflare R2
                    </div>
                    {uploadStatus && (
                      <div style={{ marginTop: '6px', fontSize: '12px', fontWeight: 700, color: uploadingImage ? '#0d56a6' : '#15803d' }}>
                        {uploadStatus}
                      </div>
                    )}
                  </div>
                )}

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
                  <div style={{ fontSize: '12px', color: '#94a3b8', textAlign: 'center', padding: '8px 0' }}>
                    Chưa có ảnh nào. Hãy nhấn Ctrl+V, kéo thả hoặc tải ảnh lên R2 (tối đa 8 ảnh).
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
                          style={{ width: '48px', height: '48px', objectFit: 'contain', backgroundColor: '#ffffff', borderRadius: '4px', border: '1px solid #e2e8f0', flexShrink: 0 }}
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
                <button type="submit" disabled={uploadingImage} style={{ padding: '9px 20px', borderRadius: '6px', border: 'none', backgroundColor: '#0d56a6', color: '#ffffff', fontWeight: 600, cursor: uploadingImage ? 'not-allowed' : 'pointer', opacity: uploadingImage ? 0.7 : 1 }}>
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
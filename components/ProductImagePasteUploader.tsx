'use client';

import { useRef, useState } from 'react';

interface ProductImagePasteUploaderProps {
  value: string;
  onChange: (url: string) => void;
  uploadEndpoint?: string;
  label?: string;
  size?: number;
}

/**
 * Chuẩn hoá bất kỳ ảnh nào về kích thước cố định 510x510px,
 * căn giữa trên nền trắng (giữ nguyên tỉ lệ, không méo ảnh).
 */
async function resizeToSquarePng(file: File, targetSize = 510): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Không thể đọc file ảnh'));
      image.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh (canvas)');

    // Nền trắng cố định
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);

    // Giữ tỉ lệ gốc, căn giữa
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
      .slice(0, 40);

    return new File([blob], `${baseName}-${targetSize}x${targetSize}.png`, {
      type: 'image/png',
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function ProductImagePasteUploader({
  value,
  onChange,
  uploadEndpoint = '/api/upload',
  label = 'Ảnh sản phẩm (tự chỉnh 510×510px & tải lên R2)',
  size = 510,
}: ProductImagePasteUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);

  const processAndUpload = async (rawFile: File) => {
    if (!rawFile.type.startsWith('image/')) {
      setError('Vui lòng chọn hoặc dán đúng định dạng hình ảnh (PNG, JPG, WebP...).');
      return;
    }

    setUploading(true);
    setError(null);
    setStatusText(`Đang chuẩn hoá ${size}×${size}px...`);

    try {
      const squareFile = await resizeToSquarePng(rawFile, size);

      setStatusText('Đang đẩy ảnh lên Cloudflare R2...');
      const formData = new FormData();
      formData.append('file', squareFile);

      const res = await fetch(uploadEndpoint, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Upload lên R2 thất bại');
      }

      const returnedUrl = data.url || data.fileUrl || data.publicUrl || data.imageUrl;
      if (!returnedUrl) {
        throw new Error('API /api/upload chưa trả về đường dẫn ảnh (url).');
      }

      onChange(returnedUrl);
      setStatusText(`Đã lưu R2 (${size}×${size}px) ✓`);
    } catch (err: any) {
      setError(err?.message || 'Có lỗi xảy ra khi xử lý/tải ảnh');
      setStatusText(null);
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          await processAndUpload(file);
        }
        return;
      }
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      await processAndUpload(file);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await processAndUpload(file);
    }
    e.target.value = '';
  };

  return (
    <div style={{ fontFamily: 'Segoe UI, Arial, sans-serif' }}>
      <label
        style={{
          display: 'block',
          fontSize: '13px',
          fontWeight: 600,
          color: '#334155',
          marginBottom: '6px',
        }}
      >
        {label}
      </label>

      <div
        tabIndex={0}
        onPaste={handlePaste}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        style={{
          display: 'flex',
          gap: '14px',
          alignItems: 'center',
          padding: '12px',
          borderRadius: '8px',
          border: dragOver ? '2px dashed #0d56a6' : '2px dashed #cbd5e1',
          backgroundColor: dragOver ? '#eff6ff' : '#f8fafc',
          outline: 'none',
          cursor: 'pointer',
        }}
      >
        {/* KHUNG XEM TRƯỚC */}
        <div
          onClick={() => inputRef.current?.click()}
          style={{
            width: '96px',
            height: '96px',
            minWidth: '96px',
            borderRadius: '6px',
            border: '1px solid #e2e8f0',
            backgroundColor: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {value ? (
            <img
              src={value}
              alt="Ảnh sản phẩm"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : (
            <span style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'center', padding: '4px' }}>
              {size}×{size}px
            </span>
          )}
        </div>

        {/* HƯỚNG DẪN & THAO TÁC */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', marginBottom: '4px' }}>
            Bấm vào khung này rồi nhấn <kbd style={{ background: '#e2e8f0', padding: '1px 6px', borderRadius: '4px' }}>Ctrl + V</kbd> để dán ảnh
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '8px' }}>
            Hoặc kéo thả / chọn ảnh từ máy — tự căn giữa nền trắng {size}×{size}px &amp; đẩy lên R2
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: '1px solid #0d56a6',
                backgroundColor: '#fff',
                color: '#0d56a6',
                fontSize: '12px',
                fontWeight: 600,
                cursor: uploading ? 'not-allowed' : 'pointer',
              }}
            >
              {uploading ? 'Đang tải lên...' : 'Chọn ảnh từ máy'}
            </button>

            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setStatusText(null);
                  setError(null);
                }}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid #fecaca',
                  backgroundColor: '#fef2f2',
                  color: '#dc2626',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Xoá ảnh
              </button>
            )}

            {statusText && (
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#15803d' }}>
                {statusText}
              </span>
            )}
          </div>

          {error && (
            <div style={{ marginTop: '6px', fontSize: '12px', color: '#dc2626', fontWeight: 500 }}>
              {error}
            </div>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />
      </div>

      {/* Ô LINK DỰ PHÒNG */}
      <input
        type="url"
        placeholder="Hoặc dán trực tiếp link ảnh (https://erp-cdn.sayda.vn/...)"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          marginTop: '6px',
          padding: '7px 10px',
          border: '1px solid #cbd5e1',
          borderRadius: '6px',
          fontSize: '12px',
          color: '#334155',
        }}
      />
    </div>
  );
}
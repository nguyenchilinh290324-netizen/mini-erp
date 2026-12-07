import { NextResponse } from 'next/server';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { r2 } from '@/lib/r2';

const BUCKET_NAME = process.env.R2_BUCKET_NAME || 'erp-miniv0';
const PUBLIC_URL = (process.env.R2_PUBLIC_URL || 'https://erp-cdn.sayda.vn').replace(/\/$/, '');

// Trích xuất key của file trên R2 từ URL công khai hoặc key trực tiếp
function extractR2Key(fileUrl: string): string | null {
  try {
    const trimmed = (fileUrl || '').trim();
    if (!trimmed) return null;

    // Nếu lưu dạng key tương đối (VD: products/17335...-abc.jpg)
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      return trimmed.replace(/^\/+/, '');
    }

    // Nếu khớp với R2_PUBLIC_URL (https://erp-cdn.sayda.vn/products/...)
    if (trimmed.startsWith(PUBLIC_URL)) {
      return decodeURIComponent(trimmed.slice(PUBLIC_URL.length).replace(/^\/+/, ''));
    }

    const parsed = new URL(trimmed);
    if (parsed.hostname.includes('sayda.vn') || parsed.hostname.includes('r2.dev')) {
      return decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    }

    return null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File;
    if (!file) {
      return NextResponse.json({ success: false, message: 'Chưa có file' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    // Thêm timestamp để tên file không bị trùng
    const fileName = `products/${Date.now()}-${file.name.replace(/\s+/g, '-')}`;

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: fileName,
      Body: buffer,
      ContentType: file.type,
    });

    await r2.send(command);

    const publicUrl = `${PUBLIC_URL}/${fileName}`;

    return NextResponse.json({ success: true, url: publicUrl, key: fileName });
  } catch (error) {
    console.error('Lỗi Upload R2:', error);
    return NextResponse.json({ success: false, message: 'Lỗi khi tải ảnh lên R2' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const url = searchParams.get('url') || '';
    const key = extractR2Key(url);

    if (!key) {
      return NextResponse.json({ success: true, message: 'Link không thuộc R2, bỏ qua xoá file' });
    }

    await r2.send(
      new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
      })
    );

    return NextResponse.json({ success: true, message: 'Đã xoá ảnh cũ trên R2', key });
  } catch (error) {
    console.error('Lỗi Xoá ảnh R2:', error);
    return NextResponse.json({ success: false, message: 'Lỗi khi xoá ảnh trên R2' }, { status: 500 });
  }
}
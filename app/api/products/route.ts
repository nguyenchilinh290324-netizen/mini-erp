import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { r2 } from '@/lib/r2';

const BUCKET_NAME = process.env.R2_BUCKET_NAME || 'erp-miniv0';
const PUBLIC_URL = (process.env.R2_PUBLIC_URL || 'https://erp-cdn.sayda.vn').replace(/\/$/, '');

async function ensureColumns(client: any) {
  await client.query(`
    ALTER TABLE products ADD COLUMN IF NOT EXISTS name_zh VARCHAR(255) DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS specification TEXT DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS category VARCHAR(255) DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255) DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS images TEXT[] DEFAULT ARRAY[]::TEXT[];
  `);
}

function normalizeImages(images: any, fallbackImageUrl?: string): string[] {
  const list: string[] = Array.isArray(images)
    ? images.map((u) => String(u || '').trim()).filter(Boolean)
    : [];

  if (list.length === 0 && fallbackImageUrl && fallbackImageUrl.trim() !== '') {
    list.push(fallbackImageUrl.trim());
  }

  return Array.from(new Set(list)).slice(0, 8);
}

function extractR2Key(fileUrl: string): string | null {
  try {
    const trimmed = (fileUrl || '').trim();
    if (!trimmed) return null;

    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      return trimmed.replace(/^\/+/, '');
    }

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

async function deleteUnusedR2Images(client: any, candidateUrls: string[]) {
  const uniqueUrls = Array.from(new Set(candidateUrls.filter(Boolean)));
  for (const url of uniqueUrls) {
    try {
      const refCheck = await client.query(
        `SELECT 1 FROM products WHERE image_url = $1 OR $1 = ANY(images) LIMIT 1`,
        [url]
      );
      if (refCheck.rows.length > 0) continue;

      const key = extractR2Key(url);
      if (key) {
        await r2.send(
          new DeleteObjectCommand({
            Bucket: BUCKET_NAME,
            Key: key,
          })
        );
      }
    } catch (err) {
      console.error('Bỏ qua lỗi xoá ảnh R2 cũ:', url, err);
    }
  }
}

export async function GET(req: Request) {
  const client = await pool.connect();
  try {
    await ensureColumns(client);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (id) {
      const productRes = await client.query(
        `SELECT id, sku, name, COALESCE(name_zh, '') as name_zh, COALESCE(specification, '') as specification,
                COALESCE(category, '') as category, COALESCE(supplier_name, '') as supplier_name,
                COALESCE(unit, 'Cái') as unit,
                COALESCE(cost_price, 0) as cost_price, COALESCE(sell_price, 0) as sell_price,
                COALESCE(stock_quantity, 0) as stock_quantity, COALESCE(image_url, '') as image_url,
                COALESCE(images, ARRAY[]::TEXT[]) as images
         FROM products
         WHERE id = $1`,
        [id]
      );

      if (productRes.rows.length === 0) {
        return NextResponse.json({ error: 'Không tìm thấy sản phẩm' }, { status: 404 });
      }

      const row = productRes.rows[0];
      row.images = normalizeImages(row.images, row.image_url);

      let transactions: any[] = [];
      try {
        const txRes = await client.query(
          `SELECT * FROM inventory_transactions WHERE product_id = $1 ORDER BY id DESC LIMIT 20`,
          [id]
        );
        transactions = txRes.rows;
      } catch {
        transactions = [];
      }

      return NextResponse.json({ product: row, transactions });
    }

    const result = await client.query(`
      SELECT id, sku, name, COALESCE(name_zh, '') as name_zh, COALESCE(specification, '') as specification,
             COALESCE(category, '') as category, COALESCE(supplier_name, '') as supplier_name,
             COALESCE(unit, 'Cái') as unit,
             COALESCE(cost_price, 0) as cost_price, COALESCE(sell_price, 0) as sell_price,
             COALESCE(stock_quantity, 0) as stock_quantity, COALESCE(image_url, '') as image_url,
             COALESCE(images, ARRAY[]::TEXT[]) as images
      FROM products
      ORDER BY id DESC
    `);

    const rows = result.rows.map((r: any) => ({
      ...r,
      images: normalizeImages(r.images, r.image_url),
    }));

    return NextResponse.json(rows);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function POST(req: Request) {
  const client = await pool.connect();
  try {
    await ensureColumns(client);
    const body = await req.json();

    // Trường hợp 1: Import hàng loạt từ Excel
    if (Array.isArray(body.items)) {
      await client.query('BEGIN');
      for (const item of body.items) {
        if (!item.sku || !item.name) continue;
        const rawLinks = String(item.image_url || '')
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const normalizedImgs = normalizeImages(item.images || rawLinks, rawLinks[0] || '');
        const mainImg = normalizedImgs[0] || '';

        await client.query(
          `INSERT INTO products (sku, name, name_zh, specification, category, supplier_name, unit, cost_price, sell_price, stock_quantity, image_url, images)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (sku) DO UPDATE SET
             name = EXCLUDED.name,
             name_zh = EXCLUDED.name_zh,
             specification = EXCLUDED.specification,
             category = EXCLUDED.category,
             supplier_name = CASE WHEN EXCLUDED.supplier_name != '' THEN EXCLUDED.supplier_name ELSE products.supplier_name END,
             unit = EXCLUDED.unit,
             cost_price = EXCLUDED.cost_price,
             sell_price = EXCLUDED.sell_price,
             stock_quantity = EXCLUDED.stock_quantity,
             image_url = CASE WHEN EXCLUDED.image_url != '' THEN EXCLUDED.image_url ELSE products.image_url END,
             images = CASE WHEN array_length(EXCLUDED.images, 1) > 0 THEN EXCLUDED.images ELSE products.images END`,
          [
            String(item.sku).trim(),
            String(item.name).trim(),
            String(item.name_zh || '').trim(),
            String(item.specification || '').trim(),
            String(item.category || '').trim(),
            String(item.supplier_name || '').trim(),
            String(item.unit || 'Cái').trim(),
            Number(item.cost_price || 0),
            Number(item.sell_price || 0),
            Number(item.stock_quantity || 0),
            mainImg,
            normalizedImgs,
          ]
        );
      }
      await client.query('COMMIT');
      return NextResponse.json({ message: 'Import thành công' });
    }

    // Trường hợp 2: Thêm hoặc cập nhật 1 sản phẩm lẻ
    const {
      id,
      sku,
      name,
      name_zh,
      specification,
      category,
      supplier_name,
      unit,
      cost_price,
      sell_price,
      stock_quantity,
      image_url,
      images,
    } = body;

    const normalizedImgs = normalizeImages(images, image_url);
    const mainImageUrl = normalizedImgs[0] || '';

    if (id) {
      const oldRes = await client.query(
        `SELECT COALESCE(image_url, '') as image_url, COALESCE(images, ARRAY[]::TEXT[]) as images FROM products WHERE id = $1`,
        [id]
      );
      const oldImages: string[] =
        oldRes.rows.length > 0
          ? normalizeImages(oldRes.rows[0].images, oldRes.rows[0].image_url)
          : [];

      await client.query(
        `UPDATE products
         SET sku = $1, name = $2, name_zh = $3, specification = $4, category = $5,
             supplier_name = $6, unit = $7, cost_price = $8, sell_price = $9, stock_quantity = $10,
             image_url = $11, images = $12
         WHERE id = $13`,
        [
          sku,
          name,
          name_zh || '',
          specification || '',
          category || '',
          supplier_name || '',
          unit || 'Cái',
          Number(cost_price || 0),
          Number(sell_price || 0),
          Number(stock_quantity || 0),
          mainImageUrl,
          normalizedImgs,
          id,
        ]
      );

      const removedImages = oldImages.filter((oldUrl) => !normalizedImgs.includes(oldUrl));
      if (removedImages.length > 0) {
        await deleteUnusedR2Images(client, removedImages);
      }

      return NextResponse.json({ message: 'Cập nhật thành công' });
    } else {
      await client.query(
        `INSERT INTO products (sku, name, name_zh, specification, category, supplier_name, unit, cost_price, sell_price, stock_quantity, image_url, images)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          sku,
          name,
          name_zh || '',
          specification || '',
          category || '',
          supplier_name || '',
          unit || 'Cái',
          Number(cost_price || 0),
          Number(sell_price || 0),
          Number(stock_quantity || 0),
          mainImageUrl,
          normalizedImgs,
        ]
      );
      return NextResponse.json({ message: 'Thêm mới thành công' });
    }
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(req: Request) {
  const client = await pool.connect();
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Thiếu ID' }, { status: 400 });

    const oldRes = await client.query(
      `SELECT COALESCE(image_url, '') as image_url, COALESCE(images, ARRAY[]::TEXT[]) as images FROM products WHERE id = $1`,
      [id]
    );
    const oldImages: string[] =
      oldRes.rows.length > 0
        ? normalizeImages(oldRes.rows[0].images, oldRes.rows[0].image_url)
        : [];

    await client.query('DELETE FROM products WHERE id = $1', [id]);

    if (oldImages.length > 0) {
      await deleteUnusedR2Images(client, oldImages);
    }

    return NextResponse.json({ message: 'Đã xoá sản phẩm và dọn ảnh R2' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}
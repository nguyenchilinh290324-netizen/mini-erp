import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { r2 } from '@/lib/r2';

const BUCKET_NAME = process.env.R2_BUCKET_NAME || 'erp-miniv0';
const PUBLIC_URL = (process.env.R2_PUBLIC_URL || 'https://erp-cdn.sayda.vn').replace(/\/$/, '');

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

function detectIndustryGroup(sku?: string, category?: string): IndustryGroup | undefined {
  const cleanCat = (category || '').trim().toLowerCase();
  if (cleanCat) {
    const byCat = INDUSTRY_GROUPS.find(
      (g) =>
        cleanCat === g.label.toLowerCase() ||
        cleanCat === g.name.toLowerCase() ||
        cleanCat.startsWith(`${g.code}.`) ||
        cleanCat.includes(g.name.toLowerCase())
    );
    if (byCat) return byCat;
  }

  const cleanSku = (sku || '').trim().toUpperCase();
  if (cleanSku) {
    const parts = cleanSku.split('-');
    const candidate = parts[0] === 'JMT' ? parts[1] : parts[0];
    return INDUSTRY_GROUPS.find((g) => g.prefix === candidate);
  }

  return undefined;
}

function isSkuMatchingPrefix(sku: string, prefix: string): boolean {
  const s = sku.trim().toUpperCase();
  const p = prefix.trim().toUpperCase();
  return s.startsWith(`${p}-`) || s.startsWith(`JMT-${p}-`);
}

function validateGroupAndSku(sku: string, category: string) {
  const cleanSku = String(sku || '').trim().toUpperCase();
  const cleanCategory = String(category || '').trim();

  if (!cleanSku) {
    return { error: 'Mã SKU không được để trống.' };
  }

  const group = detectIndustryGroup(cleanSku, cleanCategory);
  if (!group) {
    return {
      error: `SKU "${cleanSku}" hoặc danh mục "${cleanCategory || 'trống'}" không thuộc 10 nhóm ngành chuẩn (EL, TS, AT, AW, MO, PW, TT, EC, IC, OP).`,
    };
  }

  if (!isSkuMatchingPrefix(cleanSku, group.prefix)) {
    return {
      error: `Mã SKU "${cleanSku}" không khớp tiền tố "${group.prefix}-" của nhóm "${group.label}".`,
    };
  }

  return { group, normalizedSku: cleanSku, normalizedCategory: group.label };
}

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
      const errors: { row: number; sku: string; reason: string }[] = [];
      const validRows: Array<{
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
        mainImg: string;
        normalizedImgs: string[];
      }> = [];

      body.items.forEach((item: any, idx: number) => {
        if (!item.sku || !item.name) return;
        const check = validateGroupAndSku(item.sku, item.category);
        if (check.error || !check.group || !check.normalizedSku || !check.normalizedCategory) {
          errors.push({
            row: idx + 2,
            sku: String(item.sku || '').trim().toUpperCase(),
            reason: check.error || 'Dữ liệu không hợp lệ',
          });
          return;
        }

        const rawLinks = String(item.image_url || '')
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const normalizedImgs = normalizeImages(item.images || rawLinks, rawLinks[0] || '');
        const mainImg = normalizedImgs[0] || '';

        validRows.push({
          sku: check.normalizedSku,
          name: String(item.name).trim(),
          name_zh: String(item.name_zh || '').trim(),
          specification: String(item.specification || '').trim(),
          category: check.normalizedCategory,
          supplier_name: String(item.supplier_name || '').trim(),
          unit: String(item.unit || check.group.defaultUnit || 'Cái').trim(),
          cost_price: Number(item.cost_price || 0),
          sell_price: Number(item.sell_price || 0),
          stock_quantity: Number(item.stock_quantity || 0),
          mainImg,
          normalizedImgs,
        });
      });

      if (errors.length > 0) {
        return NextResponse.json(
          {
            error: `Có ${errors.length} dòng Excel không đúng chuẩn 10 nhóm ngành / tiền tố SKU.`,
            errors,
          },
          { status: 400 }
        );
      }

      await client.query('BEGIN');
      for (const row of validRows) {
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
            row.sku,
            row.name,
            row.name_zh,
            row.specification,
            row.category,
            row.supplier_name,
            row.unit,
            row.cost_price,
            row.sell_price,
            row.stock_quantity,
            row.mainImg,
            row.normalizedImgs,
          ]
        );
      }
      await client.query('COMMIT');
      return NextResponse.json({ message: 'Import thành công', count: validRows.length });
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

    if (!String(name || '').trim()) {
      return NextResponse.json({ error: 'Tên hàng hoá không được để trống' }, { status: 400 });
    }

    const check = validateGroupAndSku(sku, category);
    if (check.error || !check.group || !check.normalizedSku || !check.normalizedCategory) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const normalizedImgs = normalizeImages(images, image_url);
    const mainImageUrl = normalizedImgs[0] || '';

    if (id) {
      const oldRes = await client.query(
        `SELECT sku, COALESCE(image_url, '') as image_url, COALESCE(images, ARRAY[]::TEXT[]) as images
         FROM products WHERE id = $1`,
        [id]
      );
      if (oldRes.rows.length === 0) {
        return NextResponse.json({ error: 'Không tìm thấy sản phẩm cần cập nhật' }, { status: 404 });
      }

      // Kiểm tra nếu đổi sang mã SKU mới thì mã SKU mới chưa bị sản phẩm khác sử dụng
      const dupRes = await client.query(
        `SELECT id, sku FROM products WHERE UPPER(TRIM(sku)) = $1 AND id <> $2 LIMIT 1`,
        [check.normalizedSku, id]
      );
      if (dupRes.rows.length > 0) {
        return NextResponse.json(
          { error: `Mã SKU "${check.normalizedSku}" đã tồn tại ở sản phẩm khác (ID #${dupRes.rows[0].id}). Vui lòng chọn mã SKU mới.` },
          { status: 409 }
        );
      }

      const oldImages: string[] = normalizeImages(oldRes.rows[0].images, oldRes.rows[0].image_url);

      await client.query(
        `UPDATE products
         SET sku = $1, name = $2, name_zh = $3, specification = $4, category = $5,
             supplier_name = $6, unit = $7, cost_price = $8, sell_price = $9, stock_quantity = $10,
             image_url = $11, images = $12
         WHERE id = $13`,
        [
          check.normalizedSku,
          String(name).trim(),
          name_zh || '',
          specification || '',
          check.normalizedCategory,
          supplier_name || '',
          unit || check.group.defaultUnit || 'Cái',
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

      return NextResponse.json({ message: 'Cập nhật thành công', sku: check.normalizedSku });
    } else {
      // Kiểm tra trùng mã SKU mới khi thêm sản phẩm
      const dupRes = await client.query(
        `SELECT id, sku FROM products WHERE UPPER(TRIM(sku)) = $1 LIMIT 1`,
        [check.normalizedSku]
      );
      if (dupRes.rows.length > 0) {
        return NextResponse.json(
          { error: `Mã SKU "${check.normalizedSku}" đã tồn tại trong hệ thống. Vui lòng nhập mã SKU mới.` },
          { status: 409 }
        );
      }

      const inserted = await client.query(
        `INSERT INTO products (sku, name, name_zh, specification, category, supplier_name, unit, cost_price, sell_price, stock_quantity, image_url, images)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, sku`,
        [
          check.normalizedSku,
          String(name).trim(),
          name_zh || '',
          specification || '',
          check.normalizedCategory,
          supplier_name || '',
          unit || check.group.defaultUnit || 'Cái',
          Number(cost_price || 0),
          Number(sell_price || 0),
          Number(stock_quantity || 0),
          mainImageUrl,
          normalizedImgs,
        ]
      );

      return NextResponse.json({
        message: 'Thêm mới thành công',
        id: inserted.rows[0]?.id,
        sku: inserted.rows[0]?.sku,
      });
    }
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (error?.code === '23505') {
      return NextResponse.json(
        { error: 'Mã SKU này đã tồn tại trong hệ thống.' },
        { status: 409 }
      );
    }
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
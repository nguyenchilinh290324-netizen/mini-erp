import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';

const DATE_FIELD_MAP: Record<string, string> = {
  order_date: 'o.order_date',
  expected_date: 'o.expected_date',
  delivery_date: 'o.delivery_date',
};

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseMultiParam(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((v) => v.trim().toUpperCase())
    .filter((v) => v.length > 0 && v !== 'ALL');
}

export async function POST(req: Request) {
  const client = await pool.connect();
  try {
    // AUTO-MIGRATION: Đảm bảo có đủ bảng & cột cần thiết
    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (id SERIAL PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS order_items (id SERIAL PRIMARY KEY);

      DO $$
      BEGIN
        BEGIN ALTER TABLE orders ADD COLUMN order_number VARCHAR(50); EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN order_code VARCHAR(50); EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN order_type VARCHAR(20) DEFAULT 'PURCHASE'; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN partner_id INTEGER; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN total_amount NUMERIC(15,2) DEFAULT 0; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN vat_rate NUMERIC(5,2) DEFAULT 0; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN vat_amount NUMERIC(15,2) DEFAULT 0; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN status VARCHAR(50) DEFAULT 'PENDING'; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN order_date DATE; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE orders ADD COLUMN expected_date DATE; EXCEPTION WHEN duplicate_column THEN END;

        BEGIN ALTER TABLE order_items ADD COLUMN unit_price NUMERIC(15,2) DEFAULT 0; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE order_items ADD COLUMN quantity NUMERIC(15,2) DEFAULT 1; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE order_items ADD COLUMN product_id INTEGER; EXCEPTION WHEN duplicate_column THEN END;
        BEGIN ALTER TABLE order_items ADD COLUMN order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE; EXCEPTION WHEN duplicate_column THEN END;
      END $$;
    `);

    await client.query(`ALTER TABLE orders ALTER COLUMN order_code DROP NOT NULL`).catch(() => {});
    await client.query(`ALTER TABLE orders ALTER COLUMN order_number DROP NOT NULL`).catch(() => {});

    const body = await req.json();
    const { partner_id, order_date, expected_date, total_amount, vat_rate, vat_amount, items } = body;

    if (!partner_id || !order_date || !items || items.length === 0) {
      return NextResponse.json({ error: 'Thiếu thông tin bắt buộc' }, { status: 400 });
    }

    await client.query('BEGIN');

    const dateStr = new Date(order_date).toISOString().slice(2, 10).replace(/-/g, '');
    const countRes = await client.query(
      `
      SELECT COUNT(*) FROM orders
      WHERE order_type = 'PURCHASE'
      AND (order_number LIKE $1 OR order_code LIKE $1)
      `,
      [`PO-${dateStr}-%`]
    );

    const count = parseInt(countRes.rows[0].count, 10) + 1;
    const orderNumber = `PO-${dateStr}-${count.toString().padStart(3, '0')}`;

    const orderRes = await client.query(
      `
      INSERT INTO orders (
        order_number, order_code, order_type, partner_id,
        total_amount, vat_rate, vat_amount, status, order_date, expected_date
      )
      VALUES ($1, $2, 'PURCHASE', $3, $4, $5, $6, 'PENDING', $7, $8)
      RETURNING id
      `,
      [
        orderNumber,
        orderNumber,
        partner_id,
        total_amount,
        vat_rate || 0,
        vat_amount || 0,
        order_date,
        expected_date || null,
      ]
    );
    const orderId = orderRes.rows[0].id;

    for (const item of items) {
      await client.query(
        `
        INSERT INTO order_items (order_id, product_id, quantity, unit_price)
        VALUES ($1, $2, $3, $4)
        `,
        [orderId, item.productId, item.quantity, item.unitPrice]
      );
    }

    await client.query('COMMIT');
    return NextResponse.json({ message: 'Tạo PO thành công', orderId, orderNumber });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Lỗi tạo PO:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function GET(req: Request) {
  const client = await pool.connect();
  try {
    const { searchParams } = new URL(req.url);

    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const dateFieldKey = searchParams.get('dateField') || 'order_date';
    const dateCol = DATE_FIELD_MAP[dateFieldKey] || DATE_FIELD_MAP.order_date;
    const statuses = parseMultiParam(searchParams.get('status'));
    const paymentStatuses = parseMultiParam(searchParams.get('paymentStatus'));
    const search = (searchParams.get('search') || '').trim();
    const includeSummary =
      searchParams.get('includeSummary') === '1' ||
      searchParams.get('includeSummary') === 'true';

    // Điều kiện cơ sở (dùng để đếm số lượng theo từng trạng thái trong khoảng thời gian đã chọn)
    const baseConditions: string[] = [`o.order_type = 'PURCHASE'`];
    const baseValues: any[] = [];

    if (from && DATE_REGEX.test(from)) {
      baseValues.push(from);
      baseConditions.push(`${dateCol} >= $${baseValues.length}::date`);
    }

    if (to && DATE_REGEX.test(to)) {
      baseValues.push(to);
      baseConditions.push(`${dateCol} < ($${baseValues.length}::date + INTERVAL '1 day')`);
    }

    if (paymentStatuses.length > 0) {
      baseValues.push(paymentStatuses);
      baseConditions.push(
        `UPPER(COALESCE(o.payment_status, 'UNPAID')) = ANY($${baseValues.length}::text[])`
      );
    }

    if (search) {
      baseValues.push(`%${search}%`);
      const idx = baseValues.length;
      baseConditions.push(
        `(COALESCE(o.order_number, '') ILIKE $${idx}
          OR COALESCE(o.order_code, '') ILIKE $${idx}
          OR COALESCE(s.name, '') ILIKE $${idx}
          OR COALESCE(s.code, '') ILIKE $${idx})`
      );
    }

    // Điều kiện đầy đủ cho danh sách đơn (thêm lọc status)
    const listConditions = [...baseConditions];
    const listValues = [...baseValues];

    if (statuses.length > 0) {
      listValues.push(statuses);
      listConditions.push(`UPPER(COALESCE(o.status, 'PENDING')) = ANY($${listValues.length}::text[])`);
    }

    const listWhereSql = `WHERE ${listConditions.join(' AND ')}`;

    const result = await client.query(
      `
      SELECT
        o.*,
        COALESCE(o.order_number, o.order_code) AS display_number,
        s.name AS partner_name,
        s.code AS partner_code,
        (COALESCE(o.total_amount, 0) - COALESCE(o.paid_amount, 0)) AS remaining_amount,
        (
          o.expected_date IS NOT NULL
          AND o.expected_date < CURRENT_DATE
          AND UPPER(COALESCE(o.status, '')) NOT IN ('COMPLETED', 'RECEIVED', 'INVOICED', 'CANCELLED')
        ) AS is_overdue
      FROM orders o
      LEFT JOIN suppliers s ON o.partner_id = s.id
      ${listWhereSql}
      ORDER BY o.order_date DESC NULLS LAST, o.id DESC
      `,
      listValues
    );

    if (!includeSummary) {
      return NextResponse.json(result.rows);
    }

    const baseWhereSql = `WHERE ${baseConditions.join(' AND ')}`;

    const [kpiRes, statusCountsRes] = await Promise.all([
      client.query(
        `
        SELECT
          COUNT(o.id)::int AS total_orders,
          COALESCE(SUM(CASE WHEN UPPER(COALESCE(o.status, '')) <> 'CANCELLED' THEN COALESCE(o.total_amount, 0) ELSE 0 END), 0)::numeric AS total_amount,
          COALESCE(SUM(CASE WHEN UPPER(COALESCE(o.status, '')) <> 'CANCELLED' THEN COALESCE(o.paid_amount, 0) ELSE 0 END), 0)::numeric AS paid_amount,
          COALESCE(SUM(CASE WHEN UPPER(COALESCE(o.status, '')) <> 'CANCELLED' THEN (COALESCE(o.total_amount, 0) - COALESCE(o.paid_amount, 0)) ELSE 0 END), 0)::numeric AS remaining_amount,
          COUNT(o.id) FILTER (
            WHERE o.expected_date IS NOT NULL
              AND o.expected_date < CURRENT_DATE
              AND UPPER(COALESCE(o.status, '')) NOT IN ('COMPLETED', 'RECEIVED', 'CANCELLED')
          )::int AS overdue_count
        FROM orders o
        LEFT JOIN suppliers s ON o.partner_id = s.id
        ${listWhereSql}
        `,
        listValues
      ),
      client.query(
        `
        SELECT
          UPPER(COALESCE(o.status, 'PENDING')) AS status,
          COUNT(o.id)::int AS count
        FROM orders o
        LEFT JOIN suppliers s ON o.partner_id = s.id
        ${baseWhereSql}
        GROUP BY UPPER(COALESCE(o.status, 'PENDING'))
        `,
        baseValues
      ),
    ]);

    const statusCounts: Record<string, number> = {};
    let totalInPeriod = 0;
    for (const row of statusCountsRes.rows) {
      statusCounts[row.status] = row.count;
      totalInPeriod += row.count;
    }

    return NextResponse.json({
      orders: result.rows,
      summary: {
        total_orders: kpiRes.rows[0]?.total_orders ?? 0,
        total_in_period: totalInPeriod,
        total_amount: Number(kpiRes.rows[0]?.total_amount ?? 0),
        paid_amount: Number(kpiRes.rows[0]?.paid_amount ?? 0),
        remaining_amount: Number(kpiRes.rows[0]?.remaining_amount ?? 0),
        overdue_count: kpiRes.rows[0]?.overdue_count ?? 0,
        status_counts: statusCounts,
      },
    });
  } catch (error: any) {
    console.error('Lỗi tải danh sách PO:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}
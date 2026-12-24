import { NextResponse } from 'next/server';
import { pool } from '@/lib/db';

const ALLOWED_STATUSES = [
  'PENDING',
  'ORDERED',
  'APPROVED',
  'COMPLETED',
  'INVOICED',
  'CANCELLED',
];

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  const orderId = Number(params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: 'ID đơn hàng không hợp lệ' }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    const body = await req.json();
    const rawUrl = typeof body.pdf_url === 'string' ? body.pdf_url.trim() : '';
    const rawNotes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const rawStatus =
      typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';

    if (rawUrl && !isValidHttpUrl(rawUrl)) {
      return NextResponse.json(
        { error: 'Link hoá đơn phải bắt đầu bằng http:// hoặc https://' },
        { status: 400 }
      );
    }

    if (rawStatus && !ALLOWED_STATUSES.includes(rawStatus)) {
      return NextResponse.json({ error: 'Trạng thái không hợp lệ' }, { status: 400 });
    }

    const result = rawStatus
      ? await client.query(
          `
          UPDATE orders
          SET
            pdf_url = $1,
            notes = $2,
            status = $3,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $4 AND order_type = 'PURCHASE'
          RETURNING id, status, pdf_url, notes, updated_at
          `,
          [rawUrl || null, rawNotes || null, rawStatus, orderId]
        )
      : await client.query(
          `
          UPDATE orders
          SET
            pdf_url = $1,
            notes = $2,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $3 AND order_type = 'PURCHASE'
          RETURNING id, status, pdf_url, notes, updated_at
          `,
          [rawUrl || null, rawNotes || null, orderId]
        );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: 'Không tìm thấy đơn mua hàng (PO)' }, { status: 404 });
    }

    return NextResponse.json({
      message: 'Đã lưu hoá đơn điện tử, ghi chú và trạng thái',
      order: result.rows[0],
    });
  } catch (error: any) {
    console.error('Lỗi cập nhật hoá đơn PO:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    client.release();
  }
}
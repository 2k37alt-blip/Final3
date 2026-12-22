import type { Express, NextFunction, Request, Response } from 'express';

/**
 * Express 4 không bắt lỗi của handler async: một lần DB lỗi sẽ làm request treo hoặc sập tiến trình.
 * Hàm này bọc mọi handler đăng ký qua app.get/post/put/patch/delete để chuyển lỗi sang errorHandler.
 * Phải gọi NGAY sau khi tạo app, trước khi đăng ký route.
 */
export function enableAsyncErrors(app: Express): void {
  const wrap = (fn: unknown): unknown => {
    if (typeof fn !== 'function' || fn.length === 4) return fn; // bỏ qua error-handler (4 tham số)
    return (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = (fn as (...a: unknown[]) => unknown)(req, res, next);
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch(next);
        }
      } catch (err) {
        next(err);
      }
    };
  };

  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const original = (app as unknown as Record<string, (...a: unknown[]) => unknown>)[method].bind(app);
    (app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      if (method === 'get' && args.length === 1) return original(...args); // app.get('setting')
      return original(...args.map((a) => (Array.isArray(a) ? a.map(wrap) : wrap(a))));
    };
  }
}

export function apiNotFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Không tìm thấy API.' });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
  const status = e?.status ?? e?.statusCode ?? 500;
  if (res.headersSent) return;
  if (status === 400 && e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Nội dung JSON không hợp lệ.' });
    return;
  }
  if (status === 413) {
    res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
    return;
  }
  console.error('[api] lỗi không mong muốn:', err instanceof Error ? err.stack ?? err.message : err);
  res.status(500).json({ error: 'Lỗi máy chủ nội bộ. Vui lòng thử lại.' });
}

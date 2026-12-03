"use client";
// Lỗi phía trình duyệt làm hỏng cả trang (thay cho màn hình "Application error" tiếng Anh của Next).
// Nguyên nhân hay gặp trên Render Free: tab mở lâu, máy chủ ngủ rồi thức dậy hoặc vừa deploy bản mới nên các
// file JS cũ không còn → tự tải lại trang một lần; vẫn lỗi thì hiện nút tải lại.
import { useEffect } from "react";

const KEY = "brando-auto-reload-at";

export default function GlobalError({ error }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last > 60_000) {
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
    }
  }, [error]);

  return (
    <html lang="vi">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#1F3153", color: "#fff" }}>
        <title>BRANDO Sales Assistant</title>
        <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ maxWidth: 420, background: "#fff", color: "#1F3153", borderRadius: 16, padding: 32, textAlign: "center" }}>
            <h1 style={{ fontSize: 20, margin: "0 0 12px" }}>Trang bị lỗi khi tải</h1>
            <p style={{ fontSize: 14, lineHeight: 1.5, margin: "0 0 20px", color: "#4b5563" }}>
              Thường do ứng dụng vừa được cập nhật hoặc máy chủ vừa khởi động lại. Bấm tải lại trang, dữ liệu đã lưu không bị mất.
            </p>
            <button
              onClick={() => window.location.reload()}
              style={{ background: "#FD5115", color: "#fff", border: 0, borderRadius: 8, padding: "10px 20px", fontSize: 14, cursor: "pointer" }}
            >
              Tải lại trang
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}

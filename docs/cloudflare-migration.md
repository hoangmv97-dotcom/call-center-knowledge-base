# Chuyển backend sang Cloudflare độc lập

**Trạng thái:** Chuẩn bị, chưa triển khai. Không được merge vào main hoặc thay đổi Production trước khi hoàn tất đối soát.

## Hiện trạng và nguyên nhân
Vercel trước đây proxy trang và API tới một hostname ChatGPT Sites. Khi hostname cũ trả HTTP 404, trang Vercel vẫn báo READY nhưng người dùng không truy cập được. Nhánh này đưa upstream vào cấu hình server và thêm cơ chế xác thực giữa Vercel và Worker.

## Điều kiện bắt buộc trước khi chuyển
1. Xác minh quyền sở hữu tài khoản Cloudflare mới và quyền xuất dữ liệu từ backend cũ. Không mặc định rằng kho D1/R2 do Sites quản lý thuộc tài khoản Cloudflare cá nhân.
2. Sao lưu và đối soát D1 (schema, bản ghi, mã ticket) và R2 (toàn bộ key, nội dung, metadata, revision, file uploads, cấu hình quyền). Không tạo database/bucket trống làm Production thay thế.
3. Duy trì HOTLINE_SESSION_SECRET cũ bằng thao tác bí mật ngoài Git; cookie ghi nhận quyền sở hữu Ticket theo thiết bị được ký bằng secret này. Nếu không lấy được, phải có phương án khôi phục quyền truy cập thiết bị và được Owner duyệt; không tự gán lại owner. Giữ nguyên verifier mật khẩu trong bucket; chỉ dùng HOTLINE_ADMIN_BOOTSTRAP nếu cần theo logic hiện hành và được Owner xác nhận.
4. Sao lưu phải được mã hóa và lưu ở nơi nội bộ được phép; tuyệt đối không đưa dữ liệu, export, credential hoặc token lên GitHub.

## Chuẩn bị deployment riêng
- Sao chép wrangler.example.toml thành wrangler.toml ở bản làm việc, điền tên/ID resource đã kiểm tra. Không commit tệp local này.
- Giữ HOTLINE_DATA_READY = "0" trong lúc khôi phục dữ liệu. Chạy node build.mjs và các script check theo SKILL.md; npx wrangler deploy --dry-run --config wrangler.toml để kiểm tra gói (dùng Wrangler chính thức).
- Cấu hình secret HOTLINE_GATEWAY_SECRET ngẫu nhiên mạnh (tối thiểu 32 ký tự) cho Worker và Vercel qua secret manager của từng nền tảng. Không sao chép vào command line, chat, log hoặc repository. Cấu hình HOTLINE_SESSION_SECRET và, khi phù hợp, HOTLINE_ADMIN_BOOTSTRAP an toàn cho Worker.
- Worker chỉ phục vụ gateway đã xác thực; từ chối truy cập trực tiếp và loại bỏ identity header từ caller. Không chuyển hướng Vercel sang worker chưa được xác minh.
- Chạy kiểm thử trên bản sao dữ liệu đã ẩn thông tin nhạy cảm; kiểm tra Agent/Admin/Owner, đọc/ghi, Project/Schedule, Ticket, QA/Report, tệp và revision. Chỉ đặt HOTLINE_DATA_READY = "1" sau khi đối soát xong và được duyệt.
- Vercel dùng HOTLINE_BACKEND_ORIGIN là HTTPS origin thực của Cloudflare, không path/query; HOTLINE_GATEWAY_SECRET được đặt cho môi trường cần thiết, không đưa vào browser. Preview tiếp tục không được phép ghi vào Production. Không bật secret Production trên preview phục vụ công khai.
- Chỉ merge nhánh và cutover sau khi Worker hoạt động, dữ liệu và phân quyền khớp, kiểm tra production domain/smoke test và kế hoạch rollback. Không deploy thử bằng dữ liệu thật hoặc ghi lên kho cũ.

## Kiểm thử liên quan
`node --test scripts/gateway.test.mjs scripts/cloudflare-gateway.test.mjs`
Các test dùng mock, không tạo dữ liệu thật. E2E và toàn bộ build chỉ xác nhận sau khi có checkout đầy đủ và backend thử.

## Lưu ý
Đây là thay đổi hạ tầng; không thay đổi nghiệp vụ, bản ghi, schema, quyền Agent/Admin/Owner hay giao diện. Chức năng legacy gắn định danh ChatGPT vẫn không thể đọc qua gateway độc lập như trước; dữ liệu legacy cần quy trình khôi phục riêng do Owner xác nhận. Trạng thái 503 khi thiếu cấu hình hoặc chưa hoàn tất migration là có chủ đích để không phục vụ dữ liệu seed/trống.

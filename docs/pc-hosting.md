# Backend chạy trên PC, Vercel vẫn dùng online

## Phạm vi
Không triển khai Cloudflare hoặc ChatGPT Sites. Vercel chỉ làm gateway; Node.js 24 trên PC chạy Worker đã build, qua lớp tương thích SQLite, giữ nguyên nghiệp vụ. Dữ liệu Ticket trong tickets.sqlite; file và dữ liệu R2 trong objects.sqlite (BLOB + metadata). SQLite cục bộ không được tự đồng bộ lên GitHub hoặc cloud.

## Chuẩn bị
Clone GitHub, checkout fix/pc-hosted-backend; cài Node.js 24 bản chính thức. node build.mjs tạo dist/server/index.js. Chạy node --test scripts/gateway.test.mjs scripts/pc-gateway-guard.test.mjs scripts/pc-backend.test.mjs. Các bài kiểm thử nghiệp vụ và kiểm tra build trong SKILL.md vẫn bắt buộc.

Không có tự động tạo storage production. Tạo test rỗng riêng bằng node scripts/init-pc-test.mjs .pc-test-data. Không chuyển traffic production sang test. Để production hoạt động phải phục hồi dữ liệu gốc, đối soát D1/R2 (D1 schema, ticket IDs/serial, toàn bộ R2 key/content/metadata/revision), giữ HOTLINE_SESSION_SECRET cũ để giữ quyền truy cập Ticket theo thiết bị, giữ verifier mật khẩu trong kho đối tượng. Nếu secret hoặc backup không thể xuất, dừng và thống nhất phương án với Owner. File import dựa trên bản export thực tế, chưa được viết khi chưa có định dạng backup. Không tự thay dữ liệu thật bằng seed hoặc database rỗng.

## Vận hành PC
Đặt hai database trong thư mục riêng chỉ user/service account được truy cập, ngoài sync folder và Git. Sử dụng ổ đĩa mã hóa, backup offline mã hóa; dừng service trước khi backup cả hai database cùng thời điểm (kèm WAL/SHM nếu có). Phục hồi thử trước cutover. Không copy nguyên DB đang được ghi bằng File Explorer.
Tạo file .env.pc cục bộ (đã ignore), không commit và hạn chế quyền đọc:
- HOTLINE_DATA_DIR: đường dẫn tuyệt đối đến thư mục dữ liệu đã kiểm tra.
- HOTLINE_GATEWAY_SECRET: secret ngẫu nhiên mạnh, tối thiểu 32 ký tự, cùng giá trị với Vercel. Không dán secret vào chat/terminal log.
- HOTLINE_SESSION_SECRET: giữ giá trị cũ.
- HOTLINE_ADMIN_BOOTSTRAP: chỉ khi thực sự cần theo quy trình Owner.
- HOTLINE_BACKEND_ORIGIN: HTTPS origin đã được cấp và kiểm tra (không path/query).
- HOTLINE_DATA_READY: 1 chỉ sau khi dữ liệu và quyền đã được xác minh; 0 để không vận hành.
- HOTLINE_PC_PORT: mặc định 8787.
Khởi chạy: node --env-file=.env.pc pc/server.mjs. Server chỉ listen 127.0.0.1, từ chối trực tiếp mọi yêu cầu không có gateway secret, giữ kiểm tra role của app. Cần theo dõi, tự khởi động lại có kiểm soát, cập nhật hệ điều hành và Node, quản lý dung lượng, mất điện và sleep.

## Kết nối Vercel online — cần hạ tầng được IT phê duyệt
Dùng một reverse proxy/đường truyền HTTPS được doanh nghiệp phê duyệt, định tuyến tới 127.0.0.1:8787. Không mở SQLite, port backend, RDP hoặc file sharing ra Internet; không tự mở router port. Chỉ dùng endpoint bảo mật với kiểm tra secret, giới hạn truy cập, rate limit, TLS và log không chứa dữ liệu nhạy cảm. Không dùng tunnel công khai chung cho dữ liệu khách hàng. Địa chỉ HTTPS thực tế và chính sách mạng IT phải được xác nhận trước khi cài bất kỳ connector hoặc mở mạng. Cần kết nối Vercel đến endpoint này; nếu PC sleep/offline, website mất backend. Vercel Production env: HOTLINE_BACKEND_ORIGIN, HOTLINE_GATEWAY_SECRET. Preview không ghi production; không cấp kết nối live data cho preview public. Không merge main chỉ để thử.
Dữ liệu lưu trên PC, nhưng request/response vẫn đi qua Vercel và đường truyền mạng; xác nhận chính sách dữ liệu nội bộ phù hợp. Native Node SQLite adapter thực hiện phần D1 và R2 được app hiện tại sử dụng, không phải bản sao toàn bộ Cloudflare API. Cần E2E với dữ liệu thử, phân quyền, upload/download, concurrency, giới hạn tài nguyên, backup/restore, restart, tải thực tế, và đối soát trước khi triển khai production. Không tự động chuyển phiên bản Cloudflare cũ.

## Kiểm tra tích hợp trước cutover
Sau khi build, chạy `node scripts/check-pc-live.mjs`: chạy Worker thực qua HTTP loopback và SQLite tạm, kiểm chứng Owner, Project, Ticket, tệp đính kèm, phân tách thiết bị và lưu bền sau restart. Không dùng dữ liệu thật hoặc kết nối Vercel. Sau đó đối chiếu toàn bộ test trong SKILL.md trên PC.

## Baseline từ GitHub (không phải backup)
Nếu Owner chọn khởi tạo riêng từ bản GitHub, sau khi build chạy `node scripts/init-pc-github.mjs <new-data-directory> --accept-github-baseline` (thư mục đích chưa tồn tại). Script lưu snapshot seed đã validate vào SQLite, kiểm tra đọc lại, tạo baseline-manifest.json ghi rõ các phần thiếu và chưa production-ready. Không ghi đè thư mục có sẵn, không đẩy database vào GitHub, không tự bật HOTLINE_DATA_READY. Bản main 2add50e chỉ có 6 bản ghi seed; lịch sử Ticket, Project, QA, lịch làm việc, file đính kèm, quyền/mật khẩu và dữ liệu backend cũ chưa được khôi phục. Chỉ cutover từ baseline khi Owner chấp nhận rõ việc bắt đầu lại các dữ liệu này, đặt xác thực mới an toàn và đã xác minh đường truyền HTTPS.


## Cài đặt bản GitHub khởi tạo mới trên Windows
Owner đã lựa chọn sử dụng baseline GitHub (không khôi phục lịch sử backend cũ). Trên PC, dùng Git/VS Code và Node.js 24, mở PowerShell tại thư mục source:

```powershell
node scripts/setup-pc-github.mjs --accept-github-baseline
```

Nhập và xác nhận mật khẩu Owner mới ngay tại terminal (không hiển thị). Script build source, tạo dữ liệu tại `%LOCALAPPDATA%\CallCenterKnowledgeBase\data`, giữ `.env.pc` trong thư mục cha, tạo session/gateway secret mới và verifier Owner. Thư mục mặc định phải chưa tồn tại; có thể truyền một đường dẫn mới riêng tư ngoài repository. Script không tự mở mạng, không in khóa, không ghi đè dữ liệu, không đồng bộ cloud. Xác minh NTFS ACL chỉ cho tài khoản chạy service/administrators được phép; dùng ổ mã hóa, ngoài thư mục đồng bộ. Mật khẩu Admin chỉ do Owner đặt sau khi cài đặt và đăng nhập. Cookie cũ không còn hiệu lực với session secret mới.

Trạng thái mặc định `HOTLINE_DATA_READY=0` và origin `.invalid` nhằm ngăn khởi chạy trước khi kiểm tra. Chạy bộ test và xác nhận 6 record đúng với GitHub. Khi IT đã cấp HTTPS origin và hoàn tất kiểm tra an toàn, chỉnh `.env.pc` **trên PC**: thay origin bằng địa chỉ thực, đặt `HOTLINE_DATA_READY=1`. Dùng gateway secret giống nhau cho Vercel và PC qua quy trình bảo mật; không gửi qua chat. Sau đó khởi chạy từ thư mục source:

```powershell
node --env-file="$env:LOCALAPPDATA\CallCenterKnowledgeBase\.env.pc" pc/server.mjs
```

Đây chưa phải cutover; cần kiểm tra kết nối HTTPS, quyền truy cập, backup/restore và E2E trước khi chuyển production. Không dùng dữ liệu test làm production.

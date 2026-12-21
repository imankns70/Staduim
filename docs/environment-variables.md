# تنظیمات محیطی Worker

برای اجرای محلی، `.dev.vars.example` را به `.dev.vars` کپی کنید و فقط اطلاعات محیط آزمایشی را وارد کنید. برای Cloudflare از Secrets همان Worker یا محیط استفاده کنید. خروجی client نباید هیچ‌کدام از اطلاعات حساب را دریافت کند.

| نام | کاربرد |
|---|---|
| `DATABASE_URL` | اتصال HTTPS Neon از طریق رشتهٔ PostgreSQL برای نقش محدود `stadium_app`. از اتصال مالک فقط در مراحل جداگانهٔ مهاجرت استفاده کنید. |
| `TELEGRAM_BOT_TOKEN` | توکن Bot API برای اعتبارسنجی Mini App و ارسال پیام یا تصویر. |
| `TELEGRAM_WEBHOOK_SECRET` | secret مستقل وب‌هوک. فقط حروف لاتین، عدد، زیرخط و خط تیره. تلگرام آن را در هدر webhook می‌فرستد. |
| `TELEGRAM_BOT_USERNAME` | نام ربات برای کنترل هویت پیش از مشاهده یا تغییر webhook با ابزار مالک. |
| `TELEGRAM_CHANNEL_ID` | شناسهٔ عددی منفی کانال دعوت و انتشار. به ربات مجوز دعوت و ارسال بدهید. |
| `VARZESH3_COMPETITIONS` | JSON با کلید شناسهٔ رقابت و خصوصیات `region` و `regulationOnly`. خالی یا `{}` یعنی دریافت مسابقات و عدم امکان انتشار بازی‌های جدید از پنل. |
| `LEADERBOARD_IMAGE` | مقدار اختیاری `true` همراه binding مرورگر `BROWSER`. حالت پیش‌فرض متن است. |
| `ASSETS` و `BROWSER` | bindingهای Worker. اولی از `wrangler.jsonc` تنظیم شده، دومی برای تصویر اختیاری است. |

نمونهٔ **قالب** سیاست رقابت با شناسهٔ فرضی. `regulationOnly` را پس از اثبات قواعد همان رقابت به `true` تغییر دهید.

```json
{"12345":{"region":"iran_football","regulationOnly":false}}
```

مدیران از جدول `users` و ستون `is_admin` خوانده می‌شوند. برای مدیر نخست در محیط جدا از [ابزار مالک Node](../server/owner.js) استفاده کنید و `NEON_APP_DATABASE_URL` را فقط روی پایگاه همان محیط تنظیم کنید. شناسهٔ مدیر از درخواست عادی کاربر یا رابط مورد اعتماد قرار نمی‌گیرد.

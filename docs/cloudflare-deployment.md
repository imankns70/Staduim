# اجرای محلی و مسیر استقرار Cloudflare

این دستورها مراحل آماده‌سازی‌اند. برای محیط تولید، مهاجرت Neon، تغییر دامنه، ثبت webhook و استقرار را پس از تأیید جداگانه انجام دهید.

## اجرا و آزمون محلی

۱. از Node.js 24 استفاده کنید. `npm ci`، `npm run build` و `npm test` را اجرا کنید. آزمون Worker از درایور رسمی، پاسخ HTTPS شبیه‌سازی‌شده و موتور محلی PostgreSQL مبتنی بر PGlite استفاده می‌کند.

۲. یک Neon آزمایشی جدا آماده کنید. با اتصال مالکِ همان پایگاه `npm run neon:migrate` را اجرا کنید. برای نقش تازه پس از مهاجرت، `npm run neon:app-role` را اجرا کنید. برای نقش موجود، مجوزهای مهاجرت `008` تا `010` را روی پایگاه آزمایشی بررسی کنید. `DATABASE_URL` در فایل محلی Worker باید اتصال **نقش برنامهٔ آزمایشی** باشد.

۳. `.dev.vars` را از روی [نمونه](../.dev.vars.example) بسازید و `npm run worker:dev` را اجرا کنید. `/` و یک JS در `/assets/*` را باز کنید. `/healthz` از اجرای Worker و `/readyz` از دسترسی به شِمای Worker خبر می‌دهند. مرورگر معمولی صرفاً رابط ورود تلگرام را نمایش می‌دهد.

۴. برای اجرای رویداد زمان‌بندی در حالت محلی از Wrangler استفاده کنید.

```sh
curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*+*+*+*+*"
curl "http://127.0.0.1:8787/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*"
```

وقتی نسخهٔ Wrangler مسیر Local Explorer را اعلام می‌کند، می‌توانید همان Cron را از Local Explorer هم فراخوانی کنید. رویداد انتشار، زمان واقعی تهران را کنترل می‌کند. برای آزمون محلی خارج از بازهٔ ۰۹:۰۰ تا ۰۹:۵۹، آزمون خودکار ساعت تهران و پاسخ Bot API شبیه‌سازی‌شده را به کار می‌برد. [آزمون Cron در Cloudflare](https://developers.cloudflare.com/workers/configuration/cron-triggers/)

## محیط آزمایشی واقعی و انتقال

۱. یک Worker، دامنه، Bot و کانال **آزمایشی** جدا انتخاب کنید. از فایل تنظیمات Worker با نام مخصوص محیط و cronهای `* * * * *` و `*/5 * * * *` استفاده کنید. پس از ساخت، Secrets مورد نیاز را با `npx wrangler secret put NAME --name WORKER_NAME` تنظیم کنید. مقادیر را به‌صورت تعاملی وارد کنید. [متغیرهای محیطی](environment-variables.md)

۲. در محیط مورد تأیید، build و استقرار همان Worker را با نام صریح انجام دهید. از Dashboard در **Settings → Domains & Routes → Add → Custom Domain** دامنه را به Worker وصل کنید. دامنه باید در حساب Cloudflare موجود باشد. آدرس HTTPS همان محیط را در BotFather برای Main Mini App بگذارید. [دامنهٔ سفارشی Worker](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

۳. متغیرهای ربات و secret را در محیط جداگانهٔ CLI نیز تنظیم کنید. ابزار مالک قبل از تغییر webhook، هویت ربات را با `getMe` مقایسه می‌کند.

```sh
npm run worker:webhook -- status https://YOUR-TEST-ORIGIN
npm run worker:webhook -- register https://YOUR-TEST-ORIGIN
npm run worker:webhook -- status https://YOUR-TEST-ORIGIN
```

`register` عملیات خارجی انجام می‌دهد. فقط برای ربات آزمایشی یا پس از تأیید صریح انتقال استفاده شود. ابزار، updateهای معوق را حذف نمی‌کند و URL فعلی یا توکن را چاپ نمی‌کند.

۴. از داخل تلگرام، مینی‌اپ و پنل مدیر را روی ربات آزمایشی باز کنید. عضویت، ثبت پیش‌بینی قبل و بعد از مهلت، نهایی‌سازی آزمون، انتشار روزانه، و نبود اثر Shadow Settlement بر امتیاز واقعی را بررسی کنید. برای ارسال تصویر جدول کل پس از پیام متنی، binding مرورگر را اضافه و `LEADERBOARD_IMAGE` را روشن کنید. رندر یا فونت فارسی در کانال آزمایشی بررسی شود. [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/quick-actions/screenshot-endpoint/) · [Telegram Bot API](https://core.telegram.org/bots/api)

۵. در انتقال تأییدشدهٔ تولید، backup یا نقطهٔ بازیابی Neon و نسخهٔ قبلی Worker را ثبت کنید. هنگام انتقال تلاش‌ها، نوشتن نسخهٔ قبلی را متوقف کنید. مهاجرت افزایشی `008` تا `010` را پس از بررسی مجوز نقش اجرا کنید. پیش از فعال کردن کارهای Worker، زمان‌بندی‌های قبلی را بدون هم‌پوشانی متوقف کنید. برای بازگشت از `npm run build:host` و `npm start` با تنظیمات میزبان Node استفاده کنید. آدرس Mini App و webhook باید همراه میزبان جابه‌جا شوند. جداول و داده‌های فعلی Neon حفظ شوند.

## عملیات نگهداری

- یک انتشار در روز claim می‌شود. `sent` و شناسهٔ پیام را با کانال مقایسه کنید. اگر ردیف در `sending` ماند، ابتدا بررسی کنید پیام واقعاً ارسال شده یا نه. فقط پس از اثبات عدم ارسال و با مجوز مالک، دربارهٔ retry دستی تصمیم بگیرید.
- در حالت `shadow`، مرور امتیازهای پیشنهادی از `POST /api/adminPredictions` با اکشن `shadow_scores` و `roundId` انجام می‌شود. همین API اکشن‌های `fixtures`، `shadow`، `publish_fixture`، `manage_match` و `settle` دارد. همهٔ اکشن‌ها به هویت معتبر Telegram و مجوز مدیر نیاز دارند. برای مدیریت عادی از پنل استفاده کنید.
- نمونهٔ وضعیت‌های ورزش سه فقط برای مسابقات مشاهده‌شده اعتبار دارد. خرابی خوراک، پرونده‌های غایب و تأخیر نتایج را در staging بررسی کنید. زمان قطعی آغاز و نتیجهٔ تفکیک‌شدهٔ حذفی تا تأیید داده با بررسی انسانی تعیین می‌شوند.

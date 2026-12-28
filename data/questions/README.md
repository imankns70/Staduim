# بانک سؤال استادیوم

در [bank.jsonl](bank.jsonl) هر خط یک سؤال فارسی با چهار گزینه، حرف پاسخ درست، توضیح، منبع، دسته، سطح، قالب و کلید پایدار است. [فهرست قالب‌ها](templates.json) شامل تعداد استفاده و یک نمونه از هر قالب است. در هر دسته ۲۰۰۰ سؤال آسان، ۲۰۰۰ متوسط و ۱۰۰۰ سخت وجود دارد. سطح‌ها براساس نوع سؤال تعیین شده‌اند و هنوز با عملکرد بازیکنان سنجیده نشده‌اند.

## بسته‌های آزمایشی تنوع

مجموع ۲۵۰ سؤال آزمایشی در فایل یکپارچهٔ [diversity-sample-all-250.jsonl](diversity-sample-all-250.jsonl) قرار دارد؛ هر خط یک سؤال با همان ساختار بانک است. پنج فایل بسته‌های اولیه نیز برای ردیابی مراحل تولید حفظ شده‌اند. این مجموعه فقط برای بازبینی و آزمون تنوع است و خودکار وارد bank.jsonl، دیتابیس یا Production نمی‌شود. آزمون test/diversityQuestionBankV4.test.js کنترل می‌کند که فایل یکپارچه با پنج بستهٔ اولیه یکسان و از نظر کلید و متن سؤال یکتا باشد.

## تولید و نصب

- `npm run bank:build` داده‌های همین پوشه را بدون شبکه و مدل زبانی به ۱۰ هزار سؤال، فهرست ۱۰۰ قالب و ذخیرهٔ بازی‌ها تبدیل می‌کند. قواعد در [سازندهٔ سؤال](../../tgcloud/lib/questionFactory.js)، [آمار لیگ](../../scripts/bank/league.js) و [بازیکنان و مربیان](../../scripts/bank/people.js) هستند. ترتیب رکوردها و تیم‌ها بخشی از کلیدهاست. برای توسعه، داده‌های جدید را به انتها اضافه کنید.
- `npm run bank:check` خروجی تولید مجدد را با سه فایل مقایسه می‌کند. `npm test` ساختار، سهم هر سطح، یکتایی سؤال‌ها، زمان‌بندی و اصلاح نتایج را می‌آزماید. این بررسی‌ها درستی همهٔ داده‌های تاریخی را تضمین نمی‌کنند.
- `npm run seed` یک SQLite محلی جداگانه می‌سازد. برای Neon با اتصال مالک `npm run neon:migrate` را تا نسخهٔ ۰۱۱ اجرا کنید. سپس با متغیر محیطی `DATABASE_URL` پایگاه موردنظر، `npm run bank:import` را اجرا کنید. بانک کامل و فایل پاسخ‌ها را در پوشهٔ عمومی سایت قرار ندهید.
- برای وارد کردن فایل دیگر از `npm run bank:import -- path/to/questions.json` استفاده کنید. ورودی، آرایهٔ JSON یا JSONL با ساختار بانک است. کلید مستقل و ثابت، نام قالب، چهار گزینهٔ متمایز، پاسخ A تا D، پرسش با علامت سؤال فارسی و منبع HTTPS الزامی هستند. همهٔ رکوردها قبل از نوشتن بررسی می‌شوند. هر ۱۰۰ رکورد یک تراکنش است. در صورت قطع ارتباط اجرای مجدد مجاز است. عدد خروجی شمار نسخه‌های جدید است.
- حذف از فایل، سؤال‌های پایگاه را پاک نمی‌کند. تغییر محتوا با همان کلید و دسته، نسخهٔ جدید می‌سازد. بازی‌های قبلی همچنان نسخهٔ خودشان را دارند. سؤال غیرفعال‌شده در اجرای بعدی غیرفعال می‌ماند.

## انتشار روزانه

Worker در ساعت ۰۳:۱۰ و ۰۳:۴۰ تهران برای همان تاریخ، دو بازی از هر دسته را از [ذخیره](reserve.json) انتخاب می‌کند. طی ۶۰۰ روز متوالی ۲۴۰۰ سؤال متمایز در دسترس است. بعد از آن چرخه تکرار می‌شود و کلیدهای قبلی دوباره درج نمی‌شوند. برای ادامهٔ رشد مستقل از خوراک زنده، پیش از پایان دوره باید دادهٔ تازه به ذخیره اضافه شود.

نتایج واقعی از مشاهدات ثبت‌شدهٔ [ورزش۳](https://web-api.varzesh3.ir/v2.0/livescore/today) می‌آیند. بدون تنظیم `VARZESH3_COMPETITIONS` فقط ذخیره فعال است. برای هر شناسهٔ رقابت، دستهٔ صحیح و `regulationOnly: true` فقط برای رقابت‌های بدون وقت اضافه لازم است. نتیجه باید در هفت روز اخیر، دست‌کم سه ساعت پس از شروع بازی، با وضعیت پایان ۷، بدون تعارض و با حداقل ۱۵ دقیقه ثبات بین مشاهدات ثبت شده باشد. تغییر نتیجه در این بازه در اجرای بعد بررسی می‌شود. بانک، نتیجهٔ پیش‌بینی‌ها یا امتیاز ثبت‌شده را تغییر نمی‌دهد. کار زمان‌بندی‌شده مخصوص Cloudflare است.

## منشأ داده‌ها

- [آمار لیگ برتر ایران](https://github.com/Abbasmo72/PersianGulfLeagueIran-Stats) از Abbasmo72، با اعلام مجوز MIT در README منبع. نتایج ۱۱ فصل منتخب با آمار برد، مساوی، باخت، گل زده و خوردهٔ جدول فصل تطبیق داده شد. ردیف‌های منتخب گلزنان جداگانه پردازش شدند.
- [OpenFootball](https://github.com/openfootball/football.json) با داده‌های عمومی، نتایج ۳۳ فصل لیگ از انگلیس، اسپانیا، آلمان، ایتالیا و فرانسه. نام تیم‌ها فارسی شده و آمار از بازی‌های کامل فصل محاسبه شده است.
- [The Fjelstul World Cup Database](https://www.github.com/jfjelstul/worldcup) © 2023 Joshua C. Fjelstul, Ph.D. فهرست‌های منتخب بازیکنان و مربیان ایران و تیم‌های اروپایی گزینش، خلاصه، فارسی‌سازی و به سؤال تبدیل شده‌اند. دادهٔ اقتباسی جام جهانی و سؤال‌های برگرفته از آن تحت [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/legalcode) هستند.

### MIT License — Abbasmo72, PersianGulfLeagueIran-Stats

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## دستهٔ دانش فوتبال

فایل‌های `football-knowledge-v1.jsonl` تا `football-knowledge-v9.jsonl` بسته‌های دستهٔ `football_knowledge` هستند و در بانک اصلی سؤال‌های لیگ ایران و اروپا ادغام نشده‌اند. بانک شامل ۵۰۰ سؤال است: ۲۰۰ قوانین و تاکتیک، ۱۵۰ جام جهانی و تیم‌های ملی، ۱۰۰ رقابت‌های باشگاهی و ۵۰ رکورد و تاریخ فوتبال. هر سؤال چهار گزینه، یک پاسخ صحیح، توضیح و پیوند منبع دارد. پرسش‌های تکراری، نتایج رودرروی تاریخی دو تیم و رکوردهای متغیر فصل جاری وارد نشده‌اند.

تمام ۵۰۰ سؤال در شاخهٔ آزمایشی STADIUM وارد و تأیید شده‌اند. طرح محلی SQLite برای اجرای تست‌ها نیز با دستهٔ جدید همگام شده است. آزمون `test/footballKnowledgeBank.test.js` یکتایی و ساختار بسته‌ها را کنترل می‌کند و دستهٔ جدید در آزمون روزانه فعال است. این تغییر هنوز در Production منتشر نشده و شاخهٔ کاری باید پس از موفقیت آزمون‌های CI بازبینی و ادغام شود.

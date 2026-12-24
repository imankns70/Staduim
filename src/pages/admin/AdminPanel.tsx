import { ChannelManager } from './ChannelManager';
import { MonthlyPrizes } from './MonthlyPrizes';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { PredictionOperations } from './PredictionOperations';
import { tehranDate, workerApi } from '../../telegram';
import type { WebApp } from '../../telegram';
import { api } from '../../api/stadium';
import type { BankStats, ContestAdmin, ContestItemAdmin, InviteReport, Question } from '../../api/contracts';

export function AdminPanel({ app }: { app: WebApp }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [stats, setStats] = useState<BankStats>();
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [report, setReport] = useState<InviteReport | null>(null);
  const [contests, setContests] = useState<ContestAdmin[]>([]);
  const [questionId, setQuestionId] = useState(0);
  const [contestId, setContestId] = useState(0);
  const [items, setItems] = useState<ContestItemAdmin[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const selectedQuestion = questions.find(question => question.question_id === questionId);
  const selectedContest = contests.find(contest => contest.contestId === contestId);

  async function refresh(term = search, start = offset) {
    const [bank, rounds] = await Promise.all([
      api.adminQuestions.list(app, term, start),
      api.adminContest.list(app),
    ]);
    setSearch(term);
    setOffset(start);
    setStats(bank.stats);
    setHasMore(bank.hasMore);
    setQuestions(bank.questions);
    setQuestionId(id => bank.questions.some(q => q.question_id === id) ? id : 0);
    setContests(rounds.contests);
  }

  async function perform(action: () => Promise<void>, success = '') {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'عملیات مدیریت انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void perform(refresh); }, []);

  async function showContest(id: number) {
    setItems([]);
    if (id) {
      const result = await api.adminContest.getWithAnswers(app, id);
      setItems(result.items);
    }
    setContestId(id);
  }

  function saveQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? '').trim();
    void perform(async () => {
      let id = questionId;
      if (!id) {
        const draft = await api.adminQuestions.create(
          app, value('category') as Question['category'], value('difficulty') as Question['difficulty'],
        );
        id = draft.questionId;
        setQuestionId(id);
        // Keep a successfully created draft selectable even if its first version fails.
        await refresh("", 0);
      }
      await api.adminQuestions.addVersion(app, id, {
        questionText: value('questionText'),
        optionA: value('optionA'), optionB: value('optionB'), optionC: value('optionC'), optionD: value('optionD'),
        correctOption: value('correctOption') as 'A' | 'B' | 'C' | 'D',
        explanation: value('explanation'), source: value('source'),
      });
      await refresh(questionId ? search : '', questionId ? offset : 0);
    }, 'سؤال منتشر شد.');
  }

  function review(status: 'approved' | 'rejected') {
    if (!selectedQuestion?.version_id) return;
    const { question_id: id, version_id: version } = selectedQuestion;
    void perform(async () => {
      await api.adminQuestions.update(app, id, version, status);
      await refresh();
    }, status === 'approved' ? 'سؤال فعال شد.' : 'سؤال غیرفعال شد.');
  }

  function voidItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const itemId = Number(data.get('itemId'));
    const reason = String(data.get('reason') ?? '').trim();
    void perform(async () => {
      await api.adminContest.voidQuestion(app, contestId, itemId, reason);
      await showContest(contestId);
    }, 'سؤال باطل شد و امتیازها در بازخوانی جدول به‌روز می‌شوند.');
  }

  return (
    <section>
      <h2>مدیریت استادیوم</h2>
      <ChannelManager app={app} />
      <MonthlyPrizes app={app} />
      {message && <p role="status">{message}</p>}
      {busy && <p className="inline-loading" role="status">در حال انجام…</p>}
      <h3>بانک سؤال</h3>
      {stats && <p>سؤال‌های فعال · ایران {Number(stats.iran).toLocaleString('fa-IR')} · اروپا {Number(stats.europe).toLocaleString('fa-IR')}</p>}
      <form className="admin-form" onSubmit={event => {
        event.preventDefault();
        const term = String(new FormData(event.currentTarget).get('term') ?? '');
        void perform(() => refresh(term, 0));
      }}>
        <label className="admin-field">جست‌وجو در متن یا شمارهٔ سؤال<input key={search} name="term" defaultValue={search} maxLength={100} /></label>
        <button disabled={busy}>جست‌وجو</button>
      </form>
      {!questions.length && <p>سؤالی پیدا نشد.</p>}
      {(offset > 0 || hasMore) && <div className="navigation">
        <button disabled={busy || !offset} onClick={() => perform(() => refresh(search, offset - 50))}>قبلی</button>
        <span>صفحهٔ {(offset / 50 + 1).toLocaleString('fa-IR')}</span>
        <button disabled={busy || !hasMore} onClick={() => perform(() => refresh(search, offset + 50))}>بعدی</button>
      </div>}
      <label className="admin-field">سؤال
        <select value={questionId} disabled={busy} onChange={event => setQuestionId(Number(event.target.value))}>
          <option value={0}>سؤال جدید</option>
          {questions.map(question => <option key={question.question_id} value={question.question_id}>
            {question.question_text || 'پیش‌نویس بدون متن'} · {question.status === 'approved' ? 'فعال' : question.status === 'rejected' ? 'غیرفعال' : 'پیش‌نویس'}
          </option>)}
        </select>
      </label>
      {selectedQuestion?.bank_template ? <article>
        <p>سؤال خودکار شمارهٔ {questionId} · {selectedQuestion.question_text}</p>
        <p>{selectedQuestion.explanation}</p>
        <p>پاسخ درست · {selectedQuestion[`option_${selectedQuestion.correct_option?.toLowerCase() as 'a' | 'b' | 'c' | 'd'}`]}</p>
        <a href={selectedQuestion.source ?? undefined} target="_blank" rel="noopener noreferrer">مشاهدهٔ منبع</a>
      </article> : <form className="admin-form" key={questionId + ':' + selectedQuestion?.version_id} onSubmit={saveQuestion}>
        {!selectedQuestion && <>
          <label className="admin-field">دسته<select name="category"><option value="iran_football">فوتبال ایران</option><option value="europe_football">فوتبال اروپا</option></select></label>
          <label className="admin-field">دشواری<select name="difficulty"><option value="easy">آسان</option><option value="medium">متوسط</option><option value="hard">سخت</option></select></label>
        </>}
        <label className="admin-field">متن سؤال<input name="questionText" required maxLength={2000} defaultValue={selectedQuestion?.question_text ?? ''} /></label>
        {(['A', 'B', 'C', 'D'] as const).map(option => <label className="admin-field" key={option}>گزینه {option}
          <input name={'option' + option} required maxLength={2000}
            defaultValue={selectedQuestion?.[`option_${option.toLowerCase() as 'a' | 'b' | 'c' | 'd'}`] ?? ''} />
        </label>)}
        <label className="admin-field">پاسخ درست<select name="correctOption" defaultValue={selectedQuestion?.correct_option ?? 'A'}>
          {['A', 'B', 'C', 'D'].map(option => <option key={option}>{option}</option>)}
        </select></label>
        <label className="admin-field">توضیح پاسخ<textarea name="explanation" required maxLength={2000} defaultValue={selectedQuestion?.explanation ?? ''} /></label>
        <label className="admin-field">نشانی منبع<input name="source" type="url" required maxLength={2000} dir="ltr" defaultValue={selectedQuestion?.source ?? ''} /></label>
        <button disabled={busy}>ذخیره و انتشار</button>
      </form>}
      {selectedQuestion?.version_id && <div className="navigation">
        {selectedQuestion.status === 'rejected'
          ? <button disabled={busy} onClick={() => review('approved')}>فعال‌سازی دوباره</button>
          : <button disabled={busy} onClick={() => review('rejected')}>غیرفعال کردن سؤال</button>}
      </div>}
      <h3>مسابقهٔ روزانه</h3>
      <label className="admin-field">مسابقه
        <select value={contestId} disabled={busy} onChange={event => { const id = Number(event.target.value); void perform(() => showContest(id)); }}>
          <option value={0}>انتخاب مسابقه</option>
          {contests.map(contest => <option key={contest.contestId} value={contest.contestId}>
            {tehranDate.format(contest.contestDate)} · {contest.category === 'iran_football' ? 'ایران' :
              contest.category === 'europe_football' ? 'اروپا' : 'آرشیو'} · {contest.status === 'draft' ? 'پیش‌نویس' : contest.status === 'closed' ? 'بسته' : 'منتشرشده'}
          </option>)}
        </select>
      </label>
      {items.length > 0 && <ol>{items.map(item => <li key={item.itemId}>
        {item.questionText}{item.voidReason ? ' · باطل: ' + item.voidReason : ''}
      </li>)}</ol>}
      {selectedContest && selectedContest.status !== 'draft' && items.some(item => !item.voidReason) && (
        <form className="admin-form" onSubmit={voidItem}>
          <label className="admin-field">آیتم برای ابطال<select name="itemId" required defaultValue="">
            <option value="">انتخاب سؤال همین مسابقه</option>
            {items.filter(item => !item.voidReason).map(item => <option value={item.itemId} key={item.itemId}>{item.questionText}</option>)}
          </select></label>
          <label className="admin-field">دلیل ابطال<input name="reason" required maxLength={2000} /></label>
          <button disabled={busy}>ابطال سؤال انتخاب‌شده</button>
        </form>
      )}
      {workerApi && <PredictionOperations app={app} />}
      <h3>گزارش دعوت برای اسپانسر</h3>
      <button type="button" disabled={busy} onClick={() => void perform(async () => setReport(await api.invites.report(app)))}>
        دریافت گزارش
      </button>
      {report && <dl>
        <dt>اعضای جدید تأییدشدهٔ کانال</dt><dd>{report.verifiedMembers}</dd>
        <dt>افراد همین گروه که در مسابقه شرکت کرده‌اند</dt><dd>{report.membersWhoPlayed}</dd>
        <dt>افرادی که در سه روز شرکت کرده‌اند</dt><dd>{report.membersWhoPlayedThreeDays}</dd>
      </dl>}
    </section>
  );
}

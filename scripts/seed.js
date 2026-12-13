import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPhaseOneSqlite } from './localSqlite.js';
import { createQuestion, createQuestionVersion, reviewQuestion } from '../tgcloud/lib/questions.js';
import { createContest, addContestItems, publishContest } from '../tgcloud/lib/contests.js';
import { publishPredictionRound } from '../tgcloud/lib/predictions.js';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';

const folder = await mkdtemp(join(tmpdir(), 'stadium-seed-'));
const path = join(folder, 'stadium.sqlite');
const { sqlite, db } = await openPhaseOneSqlite(path);
const adminId = 1000000;
try {
  await db.run(
    'INSERT INTO users (user_id, is_admin, created_at, updated_at) VALUES (:id, 1, :now, :now)',
    { ':id': adminId, ':now': Date.now() },
  );
  const difficulties = ['easy', 'easy', 'medium', 'medium', 'hard'];
  const ids = [];
  for (const category of ['iran_football', 'europe_football']) {
    for (const difficulty of difficulties) {
      const questionId = await createQuestion(db, { category, difficulty, createdBy: adminId });
      const { versionId } = await createQuestionVersion(db, {
        questionId, questionText: `[نمونهٔ محلی ${questionId}] در این سؤال آزمایشی کدام گزینه درست است؟`,
        optionA: 'گزینهٔ یک', optionB: 'گزینهٔ دو', optionC: 'گزینهٔ سه', optionD: 'گزینهٔ چهار',
        correctOption: 'A', explanation: 'گزینهٔ اول برای آزمون محلی تعیین شده است.',
        source: 'https://example.test/stadium-demo',
      });
      await reviewQuestion(db, questionId, versionId, 'approved');
      ids.push(questionId);
    }
  }
  const { contestId } = await createContest(db, tehranDayStart(), adminId);
  const selection = [ids[0], ids[5], ids[2], ids[7], ids[9]];
  await addContestItems(db, contestId, selection.map((questionId, index) => ({ questionId, position: index + 1 })));
  await publishContest(db, contestId);
  const now = Date.now();
  const fixtures = [
    { home: 'تیم نمونهٔ تهران', away: 'تیم نمونهٔ اصفهان', kickoff: now + 30 * 60_000, region: 'iran_football' },
    { home: 'تیم نمونهٔ مادرید', away: 'تیم نمونهٔ میلان', kickoff: now + DAY, region: 'europe_football' },
  ];
  for (const { home, away, kickoff, region } of fixtures) {
    const { match_id } = await db.get(
      `INSERT INTO prediction_matches (home_team, away_team, scheduled_kickoff_at, region)
       VALUES (:home, :away, :kickoff, :region) RETURNING match_id`,
      { ':home': home, ':away': away, ':kickoff': kickoff, ':region': region },
    );
    await publishPredictionRound(db, match_id, kickoff, now);
  }
  console.log(`Local demo: 10 sample questions, contest ${contestId}, and ${fixtures.length} open prediction rounds`);
  console.log(path);
} finally {
  sqlite.close();
}

import { Box } from '@mui/material'
import MonthNav from '../components/MonthNav'
import MonthLabelNote from '../components/MonthLabelNote'
import CombinedSummary from '../components/CombinedSummary'
import PayabilityCard from '../components/PayabilityCard'
import NetWorthCard from '../components/NetWorthCard'
import LivingExpenseCard from '../components/LivingExpenseCard'
import IncomeSummaryCard from '../components/IncomeSummaryCard'
import { CategoryChart, CategoryBreakdown, SpendTypeChart } from '../components/CategoryViews'
import MonthlyTrendCard from '../components/MonthlyTrendCard'
import FixedInventoryCard from '../components/FixedInventoryCard'
import YearlyReviewCard from '../components/YearlyReviewCard'
import FurusatoCard from '../components/FurusatoCard'
import DiagnosisCard from '../components/DiagnosisCard'
import { CARD_LIST, fixedForYm, loadVar, primaryCutoffDay } from '../utils/ccStorage'
import { currentBillingYm } from '../utils/finance'
import { addMonth, ymStr } from '../utils/date'
import { cyclePeriodFor } from '../utils/cyclePeriod'
import { isCardVisible } from '../utils/cardVisibility'
import { useReload } from '../utils/reload'
import { useStickyState } from '../utils/useStickyState'

const forAllCards = (load, ym) =>
  CARD_LIST.flatMap((c) => load(c.id, ym).map((x) => ({ ...x, _cardId: c.id })))

/**
 * 家計タブ。見出しも中身も「請求月」で揃える。
 *
 * 以前は見出しが暦月・中身が 1 つ前の請求月で、12 月と書いてある画面に
 * 11 月請求ぶんが出ていた。どの日の利用が入るかは見出しの下に添える。
 */
export default function Kakeibo() {
  const nowYm = currentBillingYm(primaryCutoffDay())
  const [ym, setYm] = useStickyState('kk.ym', nowYm)
  // どれか 1 枚で直したら全部のカードを読み直す。手取りや週予算を直しても
  // 上の収支サマリーだけ古い数字のまま残っていた。
  // この画面が描き直されるのは月か記録が変わったときだけなので、集計は memo にしない
  const [rev, refresh] = useReload()

  const [year, month] = ym.split('-').map(Number)
  const prevYm = addMonth(ym, -1)
  const isCurrentMonth = ym === nowYm
  const allFixed = forAllCards(fixedForYm, ym)
  const allVar   = forAllCards(loadVar, ym)

  return (
    <Box sx={{ px: 2, pt: 2, pb: 10 }}>

      <MonthNav year={year} month={month} currentYm={nowYm} caption={`${cyclePeriodFor(ym).label} の利用分`}
        onStep={(n) => setYm((prev) => addMonth(prev, n))} onJump={(y, m) => setYm(ymStr(y, m))} />

      <MonthLabelNote onClosed={refresh} />

      {isCardVisible('kk.income') && (
        <IncomeSummaryCard ym={ym} isCurrentMonth={isCurrentMonth} onChanged={refresh} />
      )}

      {isCardVisible('kk.diagnosis') && <DiagnosisCard ym={ym} rev={rev} />}

      {isCardVisible('kk.combined') && <CombinedSummary ym={ym} onChanged={refresh} />}

      {/* 引き落とし予定は props を持たないので、記録を直したときは作り直して読ませる */}
      {isCardVisible('kk.payability') && <PayabilityCard key={`payability-${rev}`} />}

      {isCardVisible('kk.networth') && (
        <NetWorthCard key={`networth-${rev}`} onChanged={refresh} />
      )}

      {isCardVisible('kk.living') && <LivingExpenseCard ym={ym} onChanged={refresh} />}

      {isCardVisible('kk.trend') && <MonthlyTrendCard currentBillingYm={ym} rev={rev} />}

      {/* 1 年でいくら入っていくら残ったか。月の画面と同じ足し方で積む */}
      {isCardVisible('kk.yearlyReview') && <YearlyReviewCard key={`yearly-${year}`} year={year} rev={rev} />}

      {isCardVisible('kk.furusato') && <FurusatoCard key={`furusato-${rev}`} />}

      {/* 固定費を年額で並べる。解約する / しないの判断はここでする */}
      {isCardVisible('kk.inventory') && <FixedInventoryCard fromYm={ym} rev={rev} />}

      {isCardVisible('kk.spendType') && <SpendTypeChart varList={allVar} />}

      {isCardVisible('kk.categoryChart') && <CategoryChart fixedList={allFixed} varList={allVar} />}

      {isCardVisible('kk.categoryBreakdown') && (
        <CategoryBreakdown
          fixedList={allFixed}
          varList={allVar}
          cardId="all"
          ym={ym}
          onUpdate={refresh}
          prevFixedList={forAllCards(fixedForYm, prevYm)}
          prevVarList={forAllCards(loadVar, prevYm)}
        />
      )}

    </Box>
  )
}

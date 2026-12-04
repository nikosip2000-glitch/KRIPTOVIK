import { json, currentUser } from '../auth/_utils.js';

const FILE_TEXT = String.raw`//+------------------------------------------------------------------+
//|                                                   MomentumMaster.mq5
//|                        Momentum Master - MT5 signal indicator
//+------------------------------------------------------------------+
#property copyright "KRIPTOVIK"
#property version   "1.00"
#property description "EMA crossover + RSI confirmation signals"
#property indicator_chart_window
#property indicator_buffers 2
#property indicator_plots   2

#property indicator_label1  "BUY"
#property indicator_type1   DRAW_ARROW
#property indicator_color1  clrLimeGreen
#property indicator_width1  2

#property indicator_label2  "SELL"
#property indicator_type2   DRAW_ARROW
#property indicator_color2  clrTomato
#property indicator_width2  2

input int      FastEMAPeriod       = 9;          // Fast EMA
input int      SlowEMAPeriod       = 21;         // Slow EMA
input int      RSIPeriod           = 14;         // RSI period
input double   BuyRSILevel         = 55.0;       // RSI confirmation for BUY
input double   SellRSILevel        = 45.0;       // RSI confirmation for SELL
input int      ATRPeriod           = 14;         // ATR period for arrow spacing
input double   ArrowATRDistance    = 0.25;       // Arrow distance from candle (ATR)
input bool     EnablePopupAlert    = true;       // Popup alert
input bool     EnableSoundAlert    = true;       // Sound alert
input string   SoundFile           = "alert.wav";// Sound file in terminal Sounds folder

double BuyBuffer[];
double SellBuffer[];

int fastEMAHandle = INVALID_HANDLE;
int slowEMAHandle = INVALID_HANDLE;
int rsiHandle     = INVALID_HANDLE;
int atrHandle     = INVALID_HANDLE;

datetime lastAlertBarTime = 0;
bool firstCalculation = true;

//+------------------------------------------------------------------+
int OnInit()
{
   if(FastEMAPeriod < 1 || SlowEMAPeriod < 2 ||
      FastEMAPeriod >= SlowEMAPeriod ||
      RSIPeriod < 2 || ATRPeriod < 1 ||
      BuyRSILevel <= SellRSILevel ||
      BuyRSILevel > 100.0 || SellRSILevel < 0.0)
   {
      Print("Momentum Master: invalid input parameters.");
      return(INIT_PARAMETERS_INCORRECT);
   }

   SetIndexBuffer(0, BuyBuffer, INDICATOR_DATA);
   SetIndexBuffer(1, SellBuffer, INDICATOR_DATA);

   ArraySetAsSeries(BuyBuffer, false);
   ArraySetAsSeries(SellBuffer, false);

   PlotIndexSetInteger(0, PLOT_ARROW, 233); // Up arrow
   PlotIndexSetInteger(1, PLOT_ARROW, 234); // Down arrow
   PlotIndexSetDouble(0, PLOT_EMPTY_VALUE, EMPTY_VALUE);
   PlotIndexSetDouble(1, PLOT_EMPTY_VALUE, EMPTY_VALUE);

   IndicatorSetString(INDICATOR_SHORTNAME, "Momentum Master");

   fastEMAHandle = iMA(_Symbol, _Period, FastEMAPeriod, 0, MODE_EMA, PRICE_CLOSE);
   slowEMAHandle = iMA(_Symbol, _Period, SlowEMAPeriod, 0, MODE_EMA, PRICE_CLOSE);
   rsiHandle     = iRSI(_Symbol, _Period, RSIPeriod, PRICE_CLOSE);
   atrHandle     = iATR(_Symbol, _Period, ATRPeriod);

   if(fastEMAHandle == INVALID_HANDLE ||
      slowEMAHandle == INVALID_HANDLE ||
      rsiHandle == INVALID_HANDLE ||
      atrHandle == INVALID_HANDLE)
   {
      Print("Momentum Master: failed to create indicator handles. Error: ", GetLastError());
      return(INIT_FAILED);
   }

   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   if(fastEMAHandle != INVALID_HANDLE) IndicatorRelease(fastEMAHandle);
   if(slowEMAHandle != INVALID_HANDLE) IndicatorRelease(slowEMAHandle);
   if(rsiHandle     != INVALID_HANDLE) IndicatorRelease(rsiHandle);
   if(atrHandle     != INVALID_HANDLE) IndicatorRelease(atrHandle);
}

//+------------------------------------------------------------------+
int OnCalculate(const int rates_total,
                const int prev_calculated,
                const datetime &time[],
                const double &open[],
                const double &high[],
                const double &low[],
                const double &close[],
                const long &tick_volume[],
                const long &volume[],
                const int &spread[])
{
   int warmup = MathMax(SlowEMAPeriod, MathMax(RSIPeriod, ATRPeriod)) + 2;
   if(rates_total <= warmup)
      return(0);

   // Use chronological indexing consistently: index 0 is the oldest bar.
   ArraySetAsSeries(time, false);
   ArraySetAsSeries(high, false);
   ArraySetAsSeries(low, false);

   double fastEMA[], slowEMA[], rsi[], atr[];
   ArrayResize(fastEMA, rates_total);
   ArrayResize(slowEMA, rates_total);
   ArrayResize(rsi, rates_total);
   ArrayResize(atr, rates_total);

   ArraySetAsSeries(fastEMA, false);
   ArraySetAsSeries(slowEMA, false);
   ArraySetAsSeries(rsi, false);
   ArraySetAsSeries(atr, false);

   if(CopyBuffer(fastEMAHandle, 0, 0, rates_total, fastEMA) <= 0 ||
      CopyBuffer(slowEMAHandle, 0, 0, rates_total, slowEMA) <= 0 ||
      CopyBuffer(rsiHandle,     0, 0, rates_total, rsi)     <= 0 ||
      CopyBuffer(atrHandle,     0, 0, rates_total, atr)     <= 0)
   {
      return(prev_calculated);
   }

   int start;
   if(prev_calculated == 0)
   {
      ArrayInitialize(BuyBuffer, EMPTY_VALUE);
      ArrayInitialize(SellBuffer, EMPTY_VALUE);
      start = warmup;
   }
   else
   {
      start = MathMax(warmup, prev_calculated - 2);
   }

   // Never create a signal on the still-forming candle.
   int lastClosedBar = rates_total - 2;

   for(int i = start; i <= lastClosedBar; i++)
   {
      BuyBuffer[i]  = EMPTY_VALUE;
      SellBuffer[i] = EMPTY_VALUE;

      bool bullishCross = (fastEMA[i] > slowEMA[i] && fastEMA[i-1] <= slowEMA[i-1]);
      bool bearishCross = (fastEMA[i] < slowEMA[i] && fastEMA[i-1] >= slowEMA[i-1]);

      double offset = MathMax(atr[i] * ArrowATRDistance, _Point * 10.0);

      if(bullishCross && rsi[i] >= BuyRSILevel)
         BuyBuffer[i] = low[i] - offset;

      if(bearishCross && rsi[i] <= SellRSILevel)
         SellBuffer[i] = high[i] + offset;
   }

   // On initial attachment, show historical arrows but do not play an old alert.
   if(firstCalculation)
   {
      lastAlertBarTime = time[lastClosedBar];
      firstCalculation = false;
   }
   else if(time[lastClosedBar] != lastAlertBarTime)
   {
      if(BuyBuffer[lastClosedBar] != EMPTY_VALUE)
      {
         string message = StringFormat("Momentum Master: BUY %s, %s",
                                       _Symbol, EnumToString(_Period));
         if(EnablePopupAlert) Alert(message);
         if(EnableSoundAlert) PlaySound(SoundFile);
      }
      else if(SellBuffer[lastClosedBar] != EMPTY_VALUE)
      {
         string message = StringFormat("Momentum Master: SELL %s, %s",
                                       _Symbol, EnumToString(_Period));
         if(EnablePopupAlert) Alert(message);
         if(EnableSoundAlert) PlaySound(SoundFile);
      }

      lastAlertBarTime = time[lastClosedBar];
   }

   return(rates_total);
}
//+------------------------------------------------------------------+`;
const ITEM_ID = 'indicator-momentum-master';
const ITEM_TITLE = 'MOMENTUM MASTER';

async function ensureAccessTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_access_user_status ON kv_access_grants(user_id,status)').run();
}

export async function onRequestPost({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env);
    if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureAccessTable(env);
    const existing=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='indicator' AND item_id=? AND status='active' LIMIT 1").bind(user.id,ITEM_ID).first();
    if(existing)return json({ok:true,alreadyOwned:true});
    const now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at) VALUES(?,?, 'indicator',?,?,'active',?,?,?)")
      .bind(crypto.randomUUID(),user.id,ITEM_ID,ITEM_TITLE,user.id,now,now).run();
    return json({ok:true,alreadyOwned:false},201);
  } catch(error) {
    return json({ok:false,error:String(error?.message||'Не удалось оформить доступ к индикатору.')},500);
  }
}

export async function onRequestGet({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env);
    if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureAccessTable(env);
    const grant=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='indicator' AND item_id=? AND status='active' LIMIT 1").bind(user.id,ITEM_ID).first();
    if(!grant)return json({ok:false,error:'Сначала получите бесплатный индикатор в магазине.'},403);
    const binary=new TextEncoder().encode(FILE_TEXT);
    return new Response(binary,{
      status:200,
      headers:{
        'Content-Type':'application/octet-stream',
        'Content-Disposition':'attachment; filename="MomentumMaster.mq5"',
        'Cache-Control':'private, no-store, max-age=0',
        'X-Content-Type-Options':'nosniff'
      }
    });
  } catch(error) {
    return json({ok:false,error:String(error?.message||'Не удалось скачать индикатор.')},500);
  }
}

#property strict
#property version   "1.02"
#property description "Receives user-confirmed Boma tickets and submits them to the logged-in MT5 account."

#include <Trade/Trade.mqh>

input string BomaApiRoot = "https://boma-mu.vercel.app";
input string DeviceToken = "";
input bool AllowLiveOrders = false;
input int PollSeconds = 3;
input int DeviationPoints = 30;
input ulong MagicNumber = 6801127;

CTrade trade;
bool busy=false;
string lockName="BomaBridge.MT5.lock";

int OnInit()
  {
   if(StringFind(BomaApiRoot,"https://")!=0 || StringFind(BomaApiRoot,"YOUR-BOMA-DOMAIN")>=0)
     {
      Print("Boma Bridge: set BomaApiRoot to https://boma-mu.vercel.app in the EA inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(StringLen(DeviceToken)<32)
     {
      Print("Boma Bridge: pair this terminal in Boma and enter its device token in EA inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(!GlobalVariableCheck(lockName)) GlobalVariableSet(lockName,0.0);
   trade.SetExpertMagicNumber(MagicNumber);
   trade.SetDeviationInPoints((ulong)MathMax(0,DeviationPoints));
   trade.SetAsyncMode(false);
   EventSetTimer((int)MathMax(2,PollSeconds));
   Print("Boma Bridge MT5 ready. API: ",BomaApiRoot,". Trading is demo-only until AllowLiveOrders is enabled in EA inputs.");
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   GlobalVariableSet(lockName,0.0);
  }

void OnTimer()
  {
   if(busy) return;
   if(!GlobalVariableSetOnCondition(lockName,1.0,0.0)) return;
   busy=true;
   PollBoma();
   busy=false;
   GlobalVariableSet(lockName,0.0);
  }

bool HttpGet(string url,string &body)
  {
   char requestData[],response[];
   string responseHeaders;
   string headers="X-Boma-Device-Token: "+DeviceToken+"\r\nCache-Control: no-cache\r\n";
   ResetLastError();
   int code=WebRequest("GET",url,headers,8000,requestData,response,responseHeaders);
   if(code<0)
     {
      Print("Boma Bridge: GET failed. Add the Boma URL under MT5 Tools > Options > Expert Advisors > Allow WebRequest. Error ",GetLastError());
      return(false);
     }
   body=CharArrayToString(response,0,-1,CP_UTF8);
   if(code!=200) Print("Boma Bridge: server returned HTTP ",code," — ",body);
   return(code==200);
  }

bool HttpPost(string url,string json,string &body)
  {
   char requestData[],response[];
   string responseHeaders;
   string headers="Content-Type: application/json\r\nX-Boma-Device-Token: "+DeviceToken+"\r\n";
   StringToCharArray(json,requestData,0,WHOLE_ARRAY,CP_UTF8);
   if(ArraySize(requestData)>0) ArrayResize(requestData,ArraySize(requestData)-1);
   ResetLastError();
   int code=WebRequest("POST",url,headers,8000,requestData,response,responseHeaders);
   if(code<0)
     {
      Print("Boma Bridge: POST failed. Check MT5 WebRequest settings. Error ",GetLastError());
      return(false);
     }
   body=CharArrayToString(response,0,-1,CP_UTF8);
   return(code>=200 && code<300);
  }

string EscapeJson(string value)
  {
   StringReplace(value,"\\","\\\\");
   StringReplace(value,"\"","\\\"");
   StringReplace(value,"\r"," ");
   StringReplace(value,"\n"," ");
   return(value);
  }

void Ack(string id,string status,string message)
  {
   string response;
   string body="{\"id\":\""+id+"\",\"platform\":\"MT5\",\"status\":\""+status+"\",\"message\":\""+EscapeJson(message)+"\"}";
   HttpPost(BomaApiRoot+"/api/trading/ack",body,response);
  }

void Reject(string id,string reason)
  {
   Print("Boma Bridge ticket ",id," rejected: ",reason);
   Ack(id,"rejected",reason);
  }

void PollBoma()
  {
   string response;
   if(!HttpGet(BomaApiRoot+"/api/trading/next?platform=MT5",response)) return;
   if(StringFind(response,"TICKET|")!=0) return;
   string fields[];
   if(StringSplit(response,'|',fields)<11)
     {
      Print("Boma Bridge: malformed ticket response.");
      return;
     }
   ExecuteTicket(fields);
  }

bool ResolveBrokerSymbol(string requested,string &resolved,string &error)
  {
   if(SymbolSelect(requested,true))
     {
      resolved=requested;
      return(true);
     }
   string prefix=requested;
   StringToUpper(prefix);
   int matches=0;
   string candidate="";
   for(int index=0;index<SymbolsTotal(false);index++)
     {
      string name=SymbolName(index,false);
      string normalized=name;
      StringToUpper(normalized);
      if(StringFind(normalized,prefix)==0)
        {
         matches++;
         candidate=name;
        }
     }
   if(matches==1 && SymbolSelect(candidate,true))
     {
      resolved=candidate;
      Print("Boma Bridge: mapped requested symbol ",requested," to broker symbol ",resolved,".");
      return(true);
     }
   error=matches>1
      ? "Several broker symbols begin with "+requested+". Enter the exact symbol shown in Market Watch."
      : "Broker symbol is unavailable in Market Watch: "+requested+". Enter the exact symbol shown in Market Watch.";
   return(false);
  }

int VolumeDigits(double step)
  {
   for(int digits=0;digits<=8;digits++)
      if(MathAbs(step-NormalizeDouble(step,digits))<1e-10) return(digits);
   return(8);
  }

bool AcceptedTradeRetcode(uint code)
  {
   return(code==TRADE_RETCODE_DONE || code==TRADE_RETCODE_DONE_PARTIAL || code==TRADE_RETCODE_PLACED);
  }

void ExecuteTicket(string &fields[])
  {
   string id=fields[1], requestedSymbol=fields[2], side=fields[3], orderType=fields[4];
   string symbol, symbolError;
   double entry=StringToDouble(fields[5]), stop=StringToDouble(fields[6]), target=StringToDouble(fields[7]);
   double requestedLots=StringToDouble(fields[8]), riskPercent=StringToDouble(fields[10]);
   string seenKey="Boma.MT5."+id;
   if(GlobalVariableCheck(seenKey))
     {
      Reject(id,"This ticket was already attempted on MT5. Check the terminal order list before retrying.");
      return;
     }
   long accountMode=AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(accountMode==ACCOUNT_TRADE_MODE_REAL && !AllowLiveOrders)
     {
      Reject(id,"The EA is demo-only. Enable AllowLiveOrders explicitly in MT5 EA inputs after demo testing.");
      return;
     }
   if(accountMode==ACCOUNT_TRADE_MODE_CONTEST)
     {
      Reject(id,"Contest accounts are not supported by this bridge.");
      return;
     }
   if(!TerminalInfoInteger(TERMINAL_CONNECTED) || !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED) || !AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
     {
      Reject(id,"MT5 is offline or algorithmic trading is disabled for this terminal/account.");
      return;
     }
   if(!ResolveBrokerSymbol(requestedSymbol,symbol,symbolError))
     {
      Reject(id,symbolError);
      return;
     }
   MqlTick tick;
   ResetLastError();
   if(!SymbolInfoTick(symbol,tick) || tick.ask<=0 || tick.bid<=0)
     {
      Reject(id,"MT5 has no usable bid/ask quote for "+symbol+". Open the symbol in Market Watch and check that its market is open and receiving prices. Error "+IntegerToString(GetLastError())+".");
      return;
     }
   long quoteAge=(long)TimeCurrent()-(long)tick.time;
   if(quoteAge>30)
     {
      Reject(id,"The broker quote for "+symbol+" is stale (last tick "+TimeToString(tick.time,TIME_DATE|TIME_SECONDS)+", "+IntegerToString((int)quoteAge)+" seconds ago). Check that the market is open and MT5 is receiving prices in Market Watch.");
      return;
     }
   bool buy=(side=="BUY");
   if(!buy && side!="SELL")
     {
      Reject(id,"Unsupported direction.");
      return;
     }
   double point=SymbolInfoDouble(symbol,SYMBOL_POINT), tickSize=SymbolInfoDouble(symbol,SYMBOL_TRADE_TICK_SIZE);
   double minLot=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MIN), maxLot=SymbolInfoDouble(symbol,SYMBOL_VOLUME_MAX), lotStep=SymbolInfoDouble(symbol,SYMBOL_VOLUME_STEP);
   int digits=(int)SymbolInfoInteger(symbol,SYMBOL_DIGITS);
   if(point<=0 || tickSize<=0 || minLot<=0 || maxLot<minLot || lotStep<=0)
     {
      string details="point="+DoubleToString(point,10)+", tick size="+DoubleToString(tickSize,10)+
         ", volume min="+DoubleToString(minLot,8)+", volume max="+DoubleToString(maxLot,8)+
         ", volume step="+DoubleToString(lotStep,8);
      Reject(id,"MT5 returned incomplete contract specifications for "+symbol+" ("+details+"). Refresh the symbol in Market Watch and check its Specification.");
      return;
     }
   double lots=MathFloor(requestedLots/lotStep+1e-9)*lotStep;
   lots=NormalizeDouble(lots,VolumeDigits(lotStep));
   if(lots<minLot || lots>maxLot)
     {
      Reject(id,"Volume is outside the broker limits. Requested "+DoubleToString(requestedLots,3)+" lots.");
      return;
     }
   double market=buy ? tick.ask : tick.bid;
   double orderPrice=(orderType=="MARKET" ? market : NormalizeDouble(entry,digits));
   if(orderPrice<=0)
     {
      Reject(id,"No valid entry price is available.");
      return;
     }
   ENUM_ORDER_TYPE orderCalcType=buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(orderType=="LIMIT")
     {
      if((buy && entry>=tick.ask) || (!buy && entry<=tick.bid))
        { Reject(id,"Limit entry is on the wrong side of the current broker price."); return; }
     }
   else if(orderType=="STOP")
     {
      if((buy && entry<=tick.ask) || (!buy && entry>=tick.bid))
        { Reject(id,"Stop entry is on the wrong side of the current broker price."); return; }
     }
   else if(orderType!="MARKET")
     { Reject(id,"Unsupported order type."); return; }
   stop=NormalizeDouble(stop,digits);
   target=NormalizeDouble(target,digits);
   double validationPrice=(orderType=="MARKET" ? market : orderPrice);
   if((buy && (stop>=validationPrice || target<=validationPrice)) || (!buy && (stop<=validationPrice || target>=validationPrice)))
     { Reject(id,"Entry, stop, and target do not match the selected side at current price."); return; }
   double stopLevel=SymbolInfoInteger(symbol,SYMBOL_TRADE_STOPS_LEVEL)*point;
   if(MathAbs(validationPrice-stop)<stopLevel || MathAbs(target-validationPrice)<stopLevel || (orderType!="MARKET" && MathAbs(orderPrice-market)<stopLevel))
     { Reject(id,"Broker minimum stop or pending-entry distance would be violated."); return; }
   double projectedProfit=0.0;
   if(!OrderCalcProfit(orderCalcType,symbol,lots,validationPrice,stop,projectedProfit))
     { Reject(id,"MT5 could not calculate the loss at stop for this symbol."); return; }
   double maxRisk=AccountInfoDouble(ACCOUNT_BALANCE)*MathMin(riskPercent,5.0)/100.0;
   if(MathAbs(projectedProfit)>maxRisk)
     {
      double estimatedLoss=MathAbs(projectedProfit);
      double safeLots=MathFloor((lots*maxRisk/estimatedLoss)/lotStep+1e-9)*lotStep;
      safeLots=NormalizeDouble(safeLots,VolumeDigits(lotStep));
      string currency=AccountInfoString(ACCOUNT_CURRENCY);
      string message="Estimated stop loss is about "+DoubleToString(estimatedLoss,2)+" "+currency+
         "; the selected risk cap is "+DoubleToString(maxRisk,2)+" "+currency+".";
      if(safeLots<minLot)
         message+=" Even the broker minimum volume ("+DoubleToString(minLot,VolumeDigits(lotStep))+
            " lots) exceeds the cap at the current quote. Do not send this order.";
      else
         message+=" At the current quote, use no more than approximately "+
            DoubleToString(safeLots,VolumeDigits(lotStep))+" lots, then review the ticket again.";
      Reject(id,message);
      return;
     }
   double margin=0.0;
   ENUM_ORDER_TYPE marginType=(buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL);
   if(!OrderCalcMargin(marginType,symbol,lots,validationPrice,margin) || margin>AccountInfoDouble(ACCOUNT_MARGIN_FREE))
     { Reject(id,"Insufficient free margin for this order."); return; }
   GlobalVariableSet(seenKey,1.0);
   bool sent=false;
   if(orderType=="MARKET") sent=buy ? trade.Buy(lots,symbol,0.0,stop,target,"Boma "+id) : trade.Sell(lots,symbol,0.0,stop,target,"Boma "+id);
   else if(orderType=="LIMIT") sent=buy ? trade.BuyLimit(lots,orderPrice,symbol,stop,target,ORDER_TIME_GTC,0,"Boma "+id) : trade.SellLimit(lots,orderPrice,symbol,stop,target,ORDER_TIME_GTC,0,"Boma "+id);
   else sent=buy ? trade.BuyStop(lots,orderPrice,symbol,stop,target,ORDER_TIME_GTC,0,"Boma "+id) : trade.SellStop(lots,orderPrice,symbol,stop,target,ORDER_TIME_GTC,0,"Boma "+id);
   uint retcode=trade.ResultRetcode();
   if(!sent || !AcceptedTradeRetcode(retcode))
     {
      Reject(id,"MT5 trade request rejected: "+trade.ResultRetcodeDescription()+" ("+IntegerToString((int)retcode)+"). Check terminal Trade tab before retrying.");
      return;
     }
   GlobalVariableSet(seenKey,2.0);
   ulong order=trade.ResultOrder();
   Print("Boma Bridge: MT5 accepted order ",order," for Boma ticket ",id);
   Ack(id,"sent","MT5 accepted order "+(string)order+": "+trade.ResultRetcodeDescription());
  }

#property strict
#property version   "1.02"
#property description "Receives user-confirmed Boma tickets and submits them to the logged-in MT4 account."

input string BomaApiRoot = "https://boma-mu.vercel.app";
input string DeviceToken = "";
input bool AllowLiveOrders = false;
input int PollSeconds = 3;
input int SlippagePoints = 30;
input int MagicNumber = 6801127;

bool busy = false;
string lockName = "BomaBridge.MT4.lock";

int OnInit()
  {
   if(StringFind(BomaApiRoot,"https://")!=0 || StringFind(BomaApiRoot,"YOUR-BOMA-DOMAIN")>=0)
     {
      Print("Boma Bridge: set BomaApiRoot to https://boma-mu.vercel.app in the EA inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(StringLen(DeviceToken) < 32)
     {
      Print("Boma Bridge: pair this terminal in Boma and enter its device token in EA inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(!GlobalVariableCheck(lockName)) GlobalVariableSet(lockName,0.0);
   EventSetTimer(MathMax(2,PollSeconds));
   Print("Boma Bridge MT4 ready. API: ",BomaApiRoot,". Trading is demo-only until AllowLiveOrders is enabled in EA inputs.");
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
      Print("Boma Bridge: GET failed. Add the Boma URL under MT4 Tools > Options > Expert Advisors > Allow WebRequest. Error ",GetLastError());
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
      Print("Boma Bridge: POST failed. Check MT4 WebRequest settings. Error ",GetLastError());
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
   string body="{\"id\":\""+id+"\",\"platform\":\"MT4\",\"status\":\""+status+"\",\"message\":\""+EscapeJson(message)+"\"}";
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
   if(!HttpGet(BomaApiRoot+"/api/trading/next?platform=MT4",response)) return;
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

void ExecuteTicket(string &fields[])
  {
   string id=fields[1], requestedSymbol=fields[2], side=fields[3], orderType=fields[4];
   string symbol, symbolError;
   double entry=StringToDouble(fields[5]), stop=StringToDouble(fields[6]), target=StringToDouble(fields[7]);
   double requestedLots=StringToDouble(fields[8]), riskPercent=StringToDouble(fields[10]);
   string seenKey="Boma.MT4."+id;
   if(GlobalVariableCheck(seenKey))
     {
      Reject(id,"This ticket was already attempted on MT4. Check the terminal order list before retrying.");
      return;
     }
   if(!IsDemo() && !AllowLiveOrders)
     {
      Reject(id,"The EA is demo-only. Enable AllowLiveOrders explicitly in MT4 EA inputs after demo testing.");
      return;
     }
   if(!IsTradeAllowed() || !IsExpertEnabled())
     {
      Reject(id,"MT4 algorithmic trading is disabled or the account cannot trade.");
      return;
     }
   if(!ResolveBrokerSymbol(requestedSymbol,symbol,symbolError))
     {
      Reject(id,symbolError);
      return;
     }
   RefreshRates();
   double point=MarketInfo(symbol,MODE_POINT), tickSize=MarketInfo(symbol,MODE_TICKSIZE)*MarketInfo(symbol,MODE_POINT), tickValue=MarketInfo(symbol,MODE_TICKVALUE);
   int digits=(int)MarketInfo(symbol,MODE_DIGITS);
   double minLot=MarketInfo(symbol,MODE_MINLOT), maxLot=MarketInfo(symbol,MODE_MAXLOT), lotStep=MarketInfo(symbol,MODE_LOTSTEP);
   if(point<=0 || tickSize<=0 || tickValue<=0 || lotStep<=0)
     {
      Reject(id,"MT4 returned invalid contract specifications for "+symbol);
      return;
     }
   int lotDigits=0;
   while(lotDigits<8 && MathAbs(lotStep-NormalizeDouble(lotStep,lotDigits))>1e-10) lotDigits++;
   double lots=MathFloor(requestedLots/lotStep+1e-9)*lotStep;
   lots=NormalizeDouble(lots,lotDigits);
   if(lots<minLot || lots>maxLot)
     {
      Reject(id,"Volume is outside the broker limits. Requested "+DoubleToString(requestedLots,3)+" lots.");
      return;
     }
   bool buy=(side=="BUY");
   if(!buy && side!="SELL")
     {
      Reject(id,"Unsupported direction.");
      return;
     }
   int command=buy ? OP_BUY : OP_SELL;
   double market=buy ? MarketInfo(symbol,MODE_ASK) : MarketInfo(symbol,MODE_BID);
   double orderPrice=orderType=="MARKET" ? market : NormalizeDouble(entry,digits);
   if(market<=0 || orderPrice<=0)
     {
      Reject(id,"No current broker quote is available for "+symbol);
      return;
     }
   if(orderType=="LIMIT")
     {
      if((buy && entry>=MarketInfo(symbol,MODE_ASK)) || (!buy && entry<=MarketInfo(symbol,MODE_BID)))
        { Reject(id,"Limit entry is on the wrong side of the current broker price."); return; }
      command=buy ? OP_BUYLIMIT : OP_SELLLIMIT;
     }
   else if(orderType=="STOP")
     {
      if((buy && entry<=MarketInfo(symbol,MODE_ASK)) || (!buy && entry>=MarketInfo(symbol,MODE_BID)))
        { Reject(id,"Stop entry is on the wrong side of the current broker price."); return; }
      command=buy ? OP_BUYSTOP : OP_SELLSTOP;
     }
   else if(orderType!="MARKET")
     { Reject(id,"Unsupported order type."); return; }
   stop=NormalizeDouble(stop,digits);
   target=NormalizeDouble(target,digits);
   double validationPrice=(orderType=="MARKET" ? market : orderPrice);
   if((buy && (stop>=validationPrice || target<=validationPrice)) || (!buy && (stop<=validationPrice || target>=validationPrice)))
     { Reject(id,"Entry, stop, and target do not match the selected side at current price."); return; }
   double stopDistance=MathAbs(validationPrice-stop);
   double stopLevel=MarketInfo(symbol,MODE_STOPLEVEL)*point;
   if(stopDistance<stopLevel || MathAbs(target-validationPrice)<stopLevel || (orderType!="MARKET" && MathAbs(orderPrice-market)<stopLevel))
     { Reject(id,"Broker minimum stop or pending-entry distance would be violated."); return; }
   double riskMoney=(stopDistance/tickSize)*tickValue*lots;
   double maxRisk=AccountBalance()*MathMin(riskPercent,5.0)/100.0;
   if(riskMoney<=0 || riskMoney>maxRisk)
     {
      double safeLots=0;
      if(riskMoney>0) safeLots=MathFloor((lots*maxRisk/riskMoney)/lotStep+1e-9)*lotStep;
      safeLots=NormalizeDouble(safeLots,VolumeDigits(lotStep));
      string currency=AccountCurrency();
      string message="Estimated stop loss is about "+DoubleToString(riskMoney,2)+" "+currency+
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
   if(AccountFreeMarginCheck(symbol,buy ? OP_BUY : OP_SELL,lots)<=0)
     { Reject(id,"Insufficient free margin for this order."); return; }
   GlobalVariableSet(seenKey,1.0);
   ResetLastError();
   int ticket=OrderSend(symbol,command,lots,orderPrice,SlippagePoints,stop,target,"Boma "+id,MagicNumber,0,clrGreen);
   if(ticket<0)
     {
      int error=GetLastError();
      Reject(id,"MT4 OrderSend failed with error "+IntegerToString(error)+". Check Journal/Experts before retrying.");
      return;
     }
   GlobalVariableSet(seenKey,2.0);
   Print("Boma Bridge: MT4 accepted ticket ",ticket," for Boma order ",id);
   Ack(id,"sent","MT4 accepted order ticket "+IntegerToString(ticket));
  }

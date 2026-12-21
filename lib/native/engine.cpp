#include <node_api.h>
#include <algorithm>
#include <array>
#include <cstdint>
#include <span>
#include <stdexcept>
#include <string>
#include <vector>
namespace {
void check(bool success) { if (!success) throw std::invalid_argument("invalid newsroom input"); }
void ok(napi_status status) { check(status == napi_ok); }
using Words = std::span<const uint32_t>;
Words u32(napi_env env,napi_value value) {
    napi_typedarray_type type; size_t length; void* ptr;
    ok(napi_get_typedarray_info(env,value,&type,&length,&ptr,nullptr,nullptr));
    check(type==napi_uint32_array && length<=32000000 && (ptr||!length));
    return {static_cast<const uint32_t*>(ptr),length};
}
// Features use two consecutive sets per title (UTF-16 bigrams, then Korean words).
// Within a batch, ids are dense and the two namespaces are disjoint.
napi_value scores(napi_env env,napi_callback_info info) {
  try {
    napi_value args[3]; size_t count=3;
    ok(napi_get_cb_info(env,info,&count,args,nullptr,nullptr)); check(count==3);
    auto data=u32(env,args[0]), off=u32(env,args[1]), pairs=u32(env,args[2]);
    check(off.size()%2==1 && off[0]==0 && off.back()==data.size() && pairs.size()%2==0);
    check(std::is_sorted(off.begin(),off.end()));
    const size_t n=off.size()/2;
    for(auto p:pairs) check(p<n);
    uint32_t maxId=0;
    for(auto x:data) maxId=std::max(maxId,x);
    check(maxId<=8000000);
    std::vector<uint32_t> mark(maxId+1);
    napi_value buffer, array; void* mem;
    ok(napi_create_arraybuffer(env,pairs.size()/2*sizeof(double),&mem,&buffer));
    auto out=static_cast<double*>(mem);
    uint32_t last=UINT32_MAX, stamp=0, aCount=0,bCount=0;
    for(size_t i=0;i<pairs.size();i+=2){
        const auto a=pairs[i]*2,b=pairs[i+1]*2;
        if(last!=a){
            last=a; ++stamp;
            for(auto j=off[a]; j<off[a+2]; ++j) mark[data[j]]=stamp;
            aCount=off[a+1]-off[a]; bCount=off[a+2]-off[a+1];
        }
        uint32_t grams=0,words=0;
        for(auto j=off[b]; j<off[b+1]; ++j) grams+=mark[data[j]]==stamp;
        for(auto j=off[b+1]; j<off[b+2]; ++j) words+=mark[data[j]]==stamp;
        const auto sum=aCount+(off[b+1]-off[b]), small=std::min(bCount,off[b+2]-off[b+1]);
        out[i/2]=0.55*(sum?2.0*grams/sum:0.0)+0.45*(small?double(words)/small:0.0);
    }
    ok(napi_create_typedarray(env,napi_float64_array,pairs.size()/2,buffer,0,&array));return array;
  } catch(...) { napi_throw_error(env,nullptr,"native score batch rejected");return nullptr; }
}
using View=std::u16string_view;
constexpr std::array<View,10> tags={u"title",u"link",u"guid",u"id",u"description",u"summary",u"content:encoded",u"pubdate",u"dc:date",u"published"};
bool space(char16_t c){return c==32||(c>=9&&c<=13)||c==160||c==0xfeff||c==0x1680||(c>=0x2000&&c<=0x200a)||c==0x2028||c==0x2029||c==0x202f||c==0x205f||c==0x3000;}
// Return offsets only. JS owns entity decoding, link normalization and Date parsing.
napi_value feed(napi_env env,napi_callback_info info) {
  try {
    napi_value arg; size_t count=1,len;
    ok(napi_get_cb_info(env,info,&count,&arg,nullptr,nullptr));check(count==1);
    ok(napi_get_value_string_utf16(env,arg,nullptr,0,&len));check(len<=8000000);
    std::u16string xml(len+1,0);ok(napi_get_value_string_utf16(env,arg,xml.data(),len+1,&len));
    xml.resize(len);
    for(auto &c:xml) if(c>=u'A'&&c<=u'Z') c+=32;
    View s(xml); std::vector<uint32_t> fields;
    for(View kind:{u"item",u"entry"}){
      auto open=u"<"+std::u16string(kind),close=u"</"+std::u16string(kind)+u">";
      size_t pos=0;
      while((pos=s.find(open,pos))!=View::npos){
        const auto start=pos;pos+=open.size();
        if(pos>=len||(!space(s[pos])&&s[pos]!='>'))continue;
        const auto stop=s.find(close,++pos); if(stop==View::npos)break;
        pos=stop+close.size();
        const auto base=fields.size();check(base<26*50000);fields.resize(base+24);
        fields[base]=start;fields[base+1]=pos;
        std::array<bool,11> seen{};
        auto block=s.substr(start,pos-start);
        for(size_t j=block.find('<');j!=View::npos;j=block.find('<',j+1)){
          size_t end=j+1;
          while(end<block.size()&&((block[end]>='a'&&block[end]<='z')||block[end]==':'))++end;
          if(end==j+1||end>=block.size()||(block[end]!='>'&&!space(block[end])))continue;
          const auto key=block.substr(j+1,end-j-1);
          auto k=std::find(tags.begin(),tags.end(),key)-tags.begin();
          if(k==static_cast<ptrdiff_t>(tags.size())&&key!=u"updated")continue;
          const auto ix=base+2+2*k;if(seen[k])continue;seen[k]=true;
          const auto right=block.find('>',end);if(right==View::npos)continue;
          auto tail=block.find(u"</"+std::u16string(key)+u">",right+1);
          if(tail==View::npos)continue;
          fields[ix]=start+right+1; fields[ix+1]=start+tail;
        }
      }
      if(!fields.empty())break;
    }
    napi_value buffer,array;void* mem;
    ok(napi_create_arraybuffer(env,fields.size()*sizeof(uint32_t),&mem,&buffer));
    if(!fields.empty()) std::copy(fields.begin(),fields.end(),static_cast<uint32_t*>(mem));
    ok(napi_create_typedarray(env,napi_uint32_array,fields.size(),buffer,0,&array));return array;
  } catch(...){napi_throw_error(env,nullptr,"native feed rejected");return nullptr;}
}
}
NAPI_MODULE_INIT(){
  napi_value fn;
  if(napi_create_function(env,"scores",NAPI_AUTO_LENGTH,scores,nullptr,&fn)!=napi_ok||napi_set_named_property(env,exports,"scores",fn)!=napi_ok)return nullptr;
  if(napi_create_function(env,"feed",NAPI_AUTO_LENGTH,feed,nullptr,&fn)!=napi_ok||napi_set_named_property(env,exports,"feed",fn)!=napi_ok)return nullptr;
  return exports;
}

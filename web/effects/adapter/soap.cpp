#include "Filters/soap.cpp"
static bool reject;
[[clang::no_destroy]] static daisysp::Soap fx;
static float samples[128];
extern "C" float *init(float rate,float a,float b,float c,float d) {
    fx.Init(rate); fx.SetCenterFreq(a); fx.SetFilterBandwidth(b); reject=c!=0;
    return samples;
}
extern "C" void process(unsigned count) {
    for(unsigned i=0;i<count && i<128;++i) {
        float x=samples[i];
        fx.Process(x); samples[i]=reject?fx.Bandreject():fx.Bandpass();
    }
}

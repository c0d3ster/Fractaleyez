"""Converts MediaPipe's selfie_segmentation.tflite to src/visualization/person-mask/selfie-segmentation.onnx (docs/people-model.md).

Needs: pip install tflite onnx numpy
Run: python scripts/convert-selfie-model.py <selfie_segmentation.tflite> <out.onnx>
"""
import tflite,numpy as np,onnx,sys
from onnx import helper as H,numpy_helper as NH,TensorProto as TP
def convert(src,dst):
    b=open(src,'rb').read();m=tflite.Model.GetRootAsModel(b,0);g=m.Subgraphs(0);nodes=[];init={};const={};alias={}
    NAME={v:k for k,v in vars(tflite.BuiltinOperator).items() if isinstance(v,int)}
    shape=lambda i:g.Tensors(i).ShapeAsNumpy().tolist()
    def data(i):
        t=g.Tensors(i);d=m.Buffers(t.Buffer()).DataAsNumpy()
        if isinstance(d,int) or d is None or len(d)==0:return None
        ty={0:np.float32,1:np.float16,2:np.int32,3:np.uint8,9:np.int8}[t.Type()];return np.frombuffer(d.tobytes(),ty).reshape(shape(i))
    for i in range(g.TensorsLength()):
        d=data(i)
        if d is not None:const[i]=d
    n=lambda i:f't{i}'
    def add(name,arr):init[name]=NH.from_array(arr,name);return name
    def ref(i):
        if i in const:
            a=const[i].astype(np.float32)
            if a.ndim==4:a=a.transpose(0,3,1,2)
            elif a.ndim==1 and a.size>1:a=a.reshape(1,-1,1,1)
            return add(f'c{i}',a)
        return n(i)
    def act(kind,out):
        if kind==0:return out
        if kind==1:nodes.append(H.make_node('Relu',[out+'_p'],[out]));return out+'_p'
        if kind==3:
            add('zero',np.float32(0));add('six',np.float32(6));nodes.append(H.make_node('Clip',[out+'_p','zero','six'],[out]));return out+'_p'
        raise Exception(kind)
    def pads(ih,iw,kh,kw,sh,sw,dh,dw,p):
        if p==1:return [0,0,0,0]
        r=[]
        for i,k,s,d in((ih,kh,sh,dh),(iw,kw,sw,dw)):
            e=(k-1)*d+1;t=max((-(-i//s)-1)*s+e-i,0);r.append((t//2,t-t//2))
        return [r[0][0],r[1][0],r[0][1],r[1][1]]
    post=[]
    def emit(node,kind,out):
        # activation nodes must come after
        q=len(nodes);o=act(kind,out);a=nodes[q:];del nodes[q:];nodes.append(node(o));nodes.extend(a)
    for k in range(g.OperatorsLength()):
        op=g.Operators(k);c=m.OperatorCodes(op.OpcodeIndex());cu=c.CustomCode();nm=cu.decode() if cu else NAME[max(c.BuiltinCode(),c.DeprecatedBuiltinCode())];I=op.InputsAsNumpy().tolist();O=op.OutputsAsNumpy().tolist();o=n(O[0])
        def opt(T):
            x=T();t=op.BuiltinOptions();x.Init(t.Bytes,t.Pos);return x
        if nm=='DEQUANTIZE':const[O[0]]=const[I[0]].astype(np.float32);continue
        if nm in('CONV_2D','DEPTHWISE_CONV_2D'):
            dw=nm[0]=='D';x=opt(tflite.DepthwiseConv2DOptions if dw else tflite.Conv2DOptions);w=const[I[1]];_,ih,iw,ic=shape(I[0]);kh,kw=w.shape[1:3]
            W=w.transpose(3,0,1,2) if dw else w.transpose(0,3,1,2);add(f'w{k}',W.astype(np.float32).copy());add(f'b{k}',const[I[2]].astype(np.float32).copy())
            P=pads(ih,iw,kh,kw,x.StrideH(),x.StrideW(),x.DilationHFactor(),x.DilationWFactor(),x.Padding())
            emit(lambda oo:H.make_node('Conv',[n(I[0]),f'w{k}',f'b{k}'],[oo],kernel_shape=[kh,kw],strides=[x.StrideH(),x.StrideW()],dilations=[x.DilationHFactor(),x.DilationWFactor()],pads=P,group=ic if dw else 1),x.FusedActivationFunction(),o)
        elif nm=='HARD_SWISH':nodes.append(H.make_node('HardSwish',[n(I[0])],[o]))
        elif nm=='RELU':nodes.append(H.make_node('Relu',[n(I[0])],[o]))
        elif nm=='LOGISTIC':nodes.append(H.make_node('Sigmoid',[n(I[0])],[o]))
        elif nm in('MUL','ADD'):
            x=opt(tflite.MulOptions if nm=='MUL' else tflite.AddOptions);A=[ref(i) for i in I];emit(lambda oo:H.make_node(nm.title(),A,[oo]),x.FusedActivationFunction(),o)
        elif nm=='AVERAGE_POOL_2D':
            x=opt(tflite.Pool2DOptions);_,ih,iw,_=shape(I[0]);assert (x.FilterHeight(),x.FilterWidth())==(ih,iw),(x.FilterHeight(),ih);nodes.append(H.make_node('GlobalAveragePool',[n(I[0])],[o]))
        elif nm=='MEAN':nodes.append(H.make_node('GlobalAveragePool',[n(I[0])],[o]))
        elif nm=='RESIZE_BILINEAR':
            x=opt(tflite.ResizeBilinearOptions);_,oh,ow,_=shape(O[0]);_,ih,iw,_=shape(I[0]);print('resize',ih,iw,oh,ow,x.AlignCorners(),x.HalfPixelCenters());add(f's{k}',np.array([1,1,oh/ih,ow/iw],np.float32));nodes.append(H.make_node('Resize',[n(I[0]),'',f's{k}'],[o],mode='linear',coordinate_transformation_mode='align_corners' if x.AlignCorners() else 'half_pixel' if x.HalfPixelCenters() else 'asymmetric'))
        elif nm=='Convolution2DTransposeBias':
            cp=np.frombuffer(op.CustomOptionsAsNumpy().tobytes(),np.int32);w=const[I[1]];print('tconv',cp,w.shape,[shape(i) for i in I],shape(O[0]));add(f'w{k}',w.transpose(3,0,1,2).astype(np.float32).copy());add(f'b{k}',const[I[2]].astype(np.float32).copy());kh,kw=w.shape[1:3];s=int(shape(O[0])[1]/shape(I[0])[1]);t=kh-s
            nodes.append(H.make_node('ConvTranspose',[n(I[0]),f'w{k}',f'b{k}'],[o],kernel_shape=[kh,kw],strides=[s,s],pads=[t//2,t//2,t-t//2,t-t//2]))
        else:raise Exception(nm)
    i0,o0=g.InputsAsNumpy()[0],g.OutputsAsNumpy()[0];nc=lambda s:[s[0],s[3],s[1],s[2]]
    G=H.make_graph(nodes,'selfie',[H.make_tensor_value_info(n(i0),TP.FLOAT,nc(shape(i0)))],[H.make_tensor_value_info(n(o0),TP.FLOAT,nc(shape(o0)))],list(init.values()))
    M=H.make_model(G,opset_imports=[H.make_opsetid('',17)]);M.ir_version=9;onnx.checker.check_model(M);onnx.save(M,dst);import os;print(dst,os.path.getsize(dst))
convert(sys.argv[1], sys.argv[2])

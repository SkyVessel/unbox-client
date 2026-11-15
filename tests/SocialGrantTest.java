package dev.unbox.client;
import java.util.*;
import java.util.concurrent.*;
public final class SocialGrantTest {
 public static void main(String[] args)throws Exception{
  var field=SocialLogin.class.getDeclaredField("GRANTS");field.setAccessible(true);
  @SuppressWarnings("unchecked") var grants=(Map<String,SocialLogin.Grant>)field.get(null);
  String person=UUID.randomUUID().toString(),room=UUID.randomUUID().toString();UUID player=UUID.randomUUID();
  String secret=SocialLogin.grant(person,player,"Guest",room);var original=grants.get(person);
  try(var pool=Executors.newVirtualThreadPerTaskExecutor()){
   var jobs=new ArrayList<Future<String>>();for(int i=0;i<32;i++)jobs.add(pool.submit(()->SocialLogin.grant(person,player,"Guest",room)));
   for(var job:jobs)if(!secret.equals(job.get()))throw new AssertionError("resend rotated secret");
  }
  if(grants.get(person)!=original)throw new AssertionError("resend invalidated pending login identity");
  if(grants.get(person).expires()!=original.expires())throw new AssertionError("resend extended authorization");
  String changed=SocialLogin.grant(person,player,"Guest",UUID.randomUUID().toString());
  if(secret.equals(changed))throw new AssertionError("new world reused grant");
  var current=grants.get(person);grants.put(person,new SocialLogin.Grant(person,player,"Guest",current.secret(),room,0));
  if(current.secret().equals(SocialLogin.grant(person,player,"Guest",room)))throw new AssertionError("expired grant reused");
  current=grants.get(person);SocialLogin.retain(Set.of());
  if(current.secret().equals(SocialLogin.grant(person,player,"Guest",room)))throw new AssertionError("revoked grant reused");
  current=grants.get(person);if(current.secret().equals(SocialLogin.grant(person,UUID.randomUUID(),"Guest",room)))throw new AssertionError("changed identity reused");
  SocialLogin.clearHost();if(!grants.isEmpty())throw new AssertionError("host exit retained grants");
  System.out.println("PASS resend preserves pending grant identity; expiry, revoke, room and identity changes invalidate");
 }
}
